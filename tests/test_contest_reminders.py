import datetime as dt
import http.client
import json
import tempfile
import threading
import unittest
from http.server import ThreadingHTTPServer
from pathlib import Path
from unittest.mock import patch

import app
from admin_auth import AdminAuth
from contest_reminders import ContestReminders, calendar, platform_for_url
from database import Database, load_seed_file


class ContestReminderTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.db = Database(Path(self.temp.name) / 'test.sqlite3')
        self.db.initialize()
        self.service = ContestReminders(self.db)
        self.item = {'title': '测试比赛', 'url': 'https://ac.nowcoder.com/acm/contest/144502',
                     'startAt': '2026-12-11T19:00', 'endAt': '2026-12-11T23:00',
                     'registrationDeadline': '2026-12-10T18:00', 'recommendation': '推荐理由'}

    def test_seed_import_preserves_admin_edits_and_existing_records(self):
        member = self.db.add_manual_member('既有成员')
        seed = load_seed_file(Path(__file__).resolve().parents[1] / 'data/site.json')
        # Keep this test independent of the historical award import pipeline.
        minimal = {'meta': {}, 'honors': [], 'training': [], 'contestRecommendations': seed['contestRecommendations']}
        self.db.initialize(minimal)
        self.assertEqual(len(self.service.items()), 3)
        item = self.service.items()[0]
        self.service.save({**item, 'title': '人工修改', 'url': 'https://example.com/changed', 'published': False})
        self.db.initialize(minimal)
        items = self.service.items(include_drafts=True)
        self.assertEqual(len(items), 3)
        self.assertIn('人工修改', [row['title'] for row in items])
        self.assertEqual(len(self.service.items()), 2)
        with self.db.connect() as connection:
            self.assertIsNotNone(connection.execute('SELECT id FROM members WHERE id=?', (member,)).fetchone())

    def test_timezone_status_boundaries_and_unscheduled(self):
        self.service.save(self.item)
        for instant, expected in [('2026-12-11T10:59:59+00:00', 'upcoming'),
                                  ('2026-12-11T11:00:00+00:00', 'ongoing'),
                                  ('2026-12-11T15:00:00+00:00', 'ended')]:
            item = self.service.items(now=dt.datetime.fromisoformat(instant))[0]
            self.assertEqual(item['status'], expected)
            self.assertEqual(item['startAt'], '2026-12-11T11:00:00+00:00')
        self.service.save({'title': '待定比赛', 'url': 'https://qoj.ac/contest/1'})
        self.assertEqual(self.service.items()[-1]['status'], 'unscheduled')

    def test_validation_duplicate_links_and_optimistic_editing(self):
        for changes in ({'url': 'javascript:alert(1)'}, {'url': 'https://name:pass@example.com'},
                        {'url': 'https://example.com/\nBEGIN:VEVENT'}, {'url': 'https://example.com\\evil'},
                        {'title': ''}, {'published': 'yes'}, {'startAt': '2026-12-11'},
                        {'endAt': '2026-12-11T18:00'}, {'startAt': '', 'endAt': '2026-12-11T23:00'},
                        {'entryType': 'directory'}, {'id': True}):
            with self.subTest(changes=changes), self.assertRaises(ValueError):
                self.service.save({**self.item, **changes})
        self.assertEqual(self.service.items(include_drafts=True), [])
        contest_id = self.service.save(self.item)
        with self.assertRaises(ValueError):
            self.service.save({**self.item, 'url': self.item['url'] + '/#details'})
        item = self.service.items()[0]
        self.service.save({**item, 'title': '修改后的比赛'})
        with self.assertRaises(ValueError):
            self.service.save({**item, 'published': False})
        self.assertEqual(self.service.items()[0]['id'], contest_id)
        self.assertEqual(self.service.items()[0]['title'], '修改后的比赛')

    def test_platform_matching_checks_domain_boundaries(self):
        for url, platform in [('https://codeforces.com/gym/100001', 'gym'), ('https://codeforces.com/contest/1', 'codeforces'),
                              ('https://www.luogu.com.cn/contest/1', 'luogu'), ('https://qoj.ac/contest/1', 'qoj'),
                              ('https://cdoj.site/contest', 'cdoj'), ('https://luogu.com.cn.evil.test/1', 'other')]:
            self.assertEqual(platform_for_url(url), platform)

    def test_calendar_utc_alarms_folding_escaping_and_cancelled_updates(self):
        self.service.save({**self.item, 'title': '中文比赛' * 35 + ',;\\',
                           'recommendation': '第一行\nBEGIN:VEVENT\n第二行,;\\'})
        items = self.service.items()
        data = calendar(items)
        lines = data.split(b'\r\n')
        self.assertTrue(all(len(line) <= 75 for line in lines))
        unfolded = data.decode().replace('\r\n ', '')
        self.assertEqual(unfolded.count('BEGIN:VEVENT\r\n'), 2)  # contest and registration deadline
        self.assertIn('DTSTART:20261211T110000Z\r\n', unfolded)
        self.assertIn('DTSTART:20261210T100000Z\r\n', unfolded)
        self.assertEqual(unfolded.count('TRIGGER:-PT30M'), 2)
        self.assertIn('第一行\\nBEGIN:VEVENT\\n第二行\\,\\;\\\\', unfolded)
        self.service.save({**items[0], 'cancelled': True})
        cancelled = calendar(self.service.items()).decode().replace('\r\n ', '')
        self.assertIn('SEQUENCE:1', cancelled)
        self.assertIn('STATUS:CANCELLED', cancelled)
        self.assertNotIn('BEGIN:VALARM', cancelled)
        original_uid = next(line for line in unfolded.splitlines() if line.startswith('UID:'))
        self.assertIn(original_uid, cancelled)

    def test_directories_and_unscheduled_contests_do_not_create_fake_calendar_events(self):
        self.service.save({'title': '目录', 'url': 'https://cdoj.site/contest', 'entryType': 'directory'})
        self.service.save({'title': '待定', 'url': 'https://qoj.ac/contest/1'})
        self.assertNotIn(b'BEGIN:VEVENT', calendar(self.service.items()))


class ContestHttpTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        root = Path(self.temp.name)
        self.db = Database(root / 'site.sqlite3')
        self.db.initialize()
        self.path_patch = patch.object(app, 'DATABASE_PATH', self.db.path)
        self.path_patch.start()
        self.addCleanup(self.path_patch.stop)
        with patch.dict('os.environ', {'ADMIN_USERNAME': 'admin', 'ADMIN_PASSWORD': 'test-password-12345'}):
            self.auth = AdminAuth(root)
        self.server = ThreadingHTTPServer(('127.0.0.1', 0), app.SiteHandler)
        self.server.admin_auth = self.auth
        self.worker = threading.Thread(target=self.server.serve_forever, daemon=True)
        self.worker.start()
        self.addCleanup(self.stop)

    def stop(self):
        self.server.shutdown()
        self.server.server_close()
        self.worker.join()

    def request(self, path, *, method='GET', body=None, cookie='', csrf='', origin=None):
        connection = http.client.HTTPConnection('127.0.0.1', self.server.server_port)
        host = f'127.0.0.1:{self.server.server_port}'
        connection.request(method, path, body=json.dumps(body) if body is not None else None,
                           headers={'Content-Type': 'application/json', 'Cookie': cookie, 'X-CSRF-Token': csrf,
                                    'Origin': origin or f'http://{host}'})
        response = connection.getresponse()
        data = response.read()
        result = (response.status, dict(response.getheaders()), data)
        connection.close()
        return result

    def test_authenticated_crud_draft_calendar_head_and_spa(self):
        payload = {'title': '<测试比赛>', 'url': 'https://qoj.ac/contest/1', 'startAt': '2026-12-11T19:00'}
        self.assertEqual(self.request('/api/admin/contests')[0], 401)
        self.assertEqual(self.request('/api/admin/contest', method='POST', body=payload)[0], 401)
        token, _ = self.auth.login('admin', 'test-password-12345', '127.0.0.1')
        cookie = 'dlut_admin=' + token
        csrf = self.auth.session(cookie)['csrf']
        for changes in ({'csrf': ''}, {'origin': 'https://evil.example'}):
            self.assertEqual(self.request('/api/admin/contest', method='POST', body=payload,
                                          **{'cookie': cookie, 'csrf': csrf, **changes})[0], 403)
        self.assertEqual(self.request('/api/admin/contest', method='POST', body=payload, cookie=cookie, csrf=csrf)[0], 200)
        item = json.loads(self.request('/api/contests')[2])['items'][0]
        path = f"/api/contests/{item['id']}/calendar.ics"
        status, headers, data = self.request(path)
        self.assertEqual(status, 200)
        self.assertTrue(headers['Content-Type'].startswith('text/calendar'))
        self.assertIn(b'BEGIN:VEVENT', data)
        status, headers, head = self.request(path, method='HEAD')
        self.assertEqual((status, head), (200, b''))
        self.assertEqual(int(headers['Content-Length']), len(data))
        self.assertEqual(self.request('/contests')[0], 200)
        self.assertIn(b'/contests.js', self.request('/contests')[2])
        self.assertEqual(self.request('/api/admin/contest', method='POST', body={**item, 'published': False}, cookie=cookie, csrf=csrf)[0], 200)
        self.assertEqual(json.loads(self.request('/api/contests')[2])['items'], [])
        self.assertEqual(self.request(path)[0], 404)
        self.assertNotIn(b'BEGIN:VEVENT', self.request('/api/contests/calendar.ics')[2])
        self.assertEqual(len(json.loads(self.request('/api/admin/contests', cookie=cookie)[2])['items']), 1)


if __name__ == '__main__':
    unittest.main()
