"""Manually curated contest recommendations and portable calendar reminders."""
from __future__ import annotations

import datetime as dt
import re
import sqlite3
from urllib.parse import urlsplit, urlunsplit

from database import Database

BEIJING = dt.timezone(dt.timedelta(hours=8))
PLATFORMS = {"luogu": "洛谷", "nowcoder": "牛客", "gym": "Codeforces Gym",
             "codeforces": "Codeforces", "qoj": "QOJ", "atcoder": "AtCoder", "cdoj": "CDOJ", "other": "其他"}


def platform_for_url(url: str) -> str:
    parsed = urlsplit(url)
    host = (parsed.hostname or "").lower()
    for domain, platform in (("luogu.com.cn", "luogu"), ("luogu.com", "luogu"),
                             ("nowcoder.com", "nowcoder"), ("qoj.ac", "qoj"),
                             ("atcoder.jp", "atcoder"), ("codeforces.com", "codeforces"), ("cdoj.site", "cdoj")):
        if host == domain or host.endswith("." + domain):
            return "gym" if platform == "codeforces" and parsed.path.startswith("/gym/") else platform
    return "other"


def parse_time(value: object, label: str) -> str:
    if value in (None, ""):
        return ""
    if not isinstance(value, str) or not re.fullmatch(
            r"\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2})?(?:Z|[+-]\d{2}:\d{2})?", value):
        raise ValueError(f"{label}格式无效，请填写日期和时间")
    try:
        stamp = dt.datetime.fromisoformat(value.replace("Z", "+00:00"))
        stamp = stamp.replace(tzinfo=BEIJING) if stamp.tzinfo is None else stamp
        return stamp.astimezone(dt.timezone.utc).isoformat(timespec="seconds")
    except (ValueError, OverflowError) as exc:
        raise ValueError(f"{label}无效") from exc


def contest_status(item: dict, now: dt.datetime) -> str:
    if item.get("entryType") == "directory":
        return "directory"
    if item["cancelled"]:
        return "cancelled"
    if not item["startAt"]:
        return "unscheduled"
    if now < dt.datetime.fromisoformat(item["startAt"]):
        return "upcoming"
    if not item["endAt"]:
        return "started"
    return "ongoing" if now < dt.datetime.fromisoformat(item["endAt"]) else "ended"


def seed_contests(connection: sqlite3.Connection, items: list[dict]) -> None:
    # Each shipped recommendation imports once; admin edits and hidden items survive restarts.
    for item in items:
        key = "contest_recommendation:" + item["seedId"]
        if connection.execute("SELECT 1 FROM metadata WHERE key=?", (key,)).fetchone():
            continue
        connection.execute(
            "INSERT INTO contest_reminders(title,url,recommendation,start_at,end_at,registration_deadline,entry_type) "
            "VALUES (?,?,?,?,?,?,?) ON CONFLICT(url) DO NOTHING",
            (item["title"], item["url"], item.get("recommendation", ""),
             parse_time(item.get("startAt"), "开赛时间"), parse_time(item.get("endAt"), "结束时间"),
             parse_time(item.get("registrationDeadline"), "报名截止时间"), item.get("entryType", "contest")))
        connection.execute("INSERT INTO metadata(key,value) VALUES (?, '1')", (key,))


class ContestReminders:
    def __init__(self, database: Database):
        self.database = database

    def save(self, body: dict) -> int:
        def text(key, limit, required=False):
            value = body.get(key, "")
            if not isinstance(value, str) or len(value) > limit or (required and not value.strip()):
                raise ValueError(f"{key}不能为空或超出长度限制" if required else f"{key}格式或长度无效")
            return value.strip()

        title, url = text("title", 200, True), text("url", 1500, True)
        parsed = urlsplit(url)
        if (parsed.scheme not in {"https", "http"} or not parsed.hostname or parsed.username is not None
                or parsed.password is not None or re.search(r"[\s\\\x00-\x1f\x7f]", url)):
            raise ValueError("请填写有效的 HTTP / HTTPS 比赛链接")
        # Fragments and a trailing slash should not create duplicate recommendations.
        url = urlunsplit((parsed.scheme, parsed.netloc.lower(), parsed.path.rstrip("/"), parsed.query, ""))
        start, end, deadline = (parse_time(body.get(key), label) for key, label in (
            ("startAt", "开赛时间"), ("endAt", "结束时间"), ("registrationDeadline", "报名截止时间")))
        if end and (not start or end <= start):
            raise ValueError("结束时间必须晚于开赛时间，请先填写开赛时间")
        entry_type = body.get("entryType", "contest")
        if entry_type not in ("contest", "directory"):
            raise ValueError("条目类型无效")
        if entry_type == "directory" and (start or end or deadline):
            raise ValueError("比赛目录不填写赛程，请为具体比赛单独建条目")
        for key in ("published", "pinned", "cancelled"):
            if key in body and type(body[key]) is not bool:
                raise ValueError(f"{key}必须是布尔值")
        contest_id = body.get("id")
        if contest_id is not None and (type(contest_id) is not int or contest_id <= 0):
            raise ValueError("比赛 ID 无效")
        values = (title, url, text("recommendation", 2000), start, end, deadline,
                  body.get("published", True), body.get("pinned", False), body.get("cancelled", False), entry_type)
        with self.database.connect() as connection:
            try:
                if contest_id is None:
                    cursor = connection.execute(
                        "INSERT INTO contest_reminders(title,url,recommendation,start_at,end_at,registration_deadline,"
                        "published,pinned,cancelled,entry_type) VALUES (?,?,?,?,?,?,?,?,?,?)", values)
                    return cursor.lastrowid
                if type(body.get("version")) is not int:
                    raise ValueError("请刷新比赛列表后再修改")
                cursor = connection.execute(
                    "UPDATE contest_reminders SET title=?,url=?,recommendation=?,start_at=?,end_at=?,"
                    "registration_deadline=?,published=?,pinned=?,cancelled=?,entry_type=?,version=version+1,"
                    "updated_at=strftime('%Y-%m-%dT%H:%M:%SZ','now') WHERE id=? AND version=?",
                    (*values, contest_id, body["version"]))
                if cursor.rowcount != 1:
                    raise ValueError("比赛不存在或已被修改，请刷新后重试")
            except sqlite3.IntegrityError as exc:
                raise ValueError("这个比赛链接已收录，请修改原有条目") from exc
        return contest_id

    def items(self, *, include_drafts=False, now=None) -> list[dict]:
        now = now or dt.datetime.now(dt.timezone.utc)
        with self.database.connect() as connection:
            rows = connection.execute("SELECT * FROM contest_reminders" +
                                      ("" if include_drafts else " WHERE published=1")).fetchall()
        result = []
        for row in rows:
            item = {"id": row["id"], "title": row["title"], "url": row["url"],
                    "platform": platform_for_url(row["url"]), "entryType": row["entry_type"], "recommendation": row["recommendation"],
                    "startAt": row["start_at"], "endAt": row["end_at"],
                    "registrationDeadline": row["registration_deadline"], "pinned": bool(row["pinned"]),
                    "cancelled": bool(row["cancelled"]), "updatedAt": row["updated_at"], "version": row["version"]}
            item["status"] = contest_status(item, now)
            if include_drafts:
                item["published"] = bool(row["published"])
            result.append(item)
        return sorted(result, key=lambda item: (not item["pinned"], item["startAt"] or "9999", item["id"]))


def calendar(items: list[dict]) -> bytes:
    """RFC 5545: stable UIDs, UTC times, escaped text, CRLF and 75-octet folding."""
    def escape(value):
        return str(value).replace("\\", "\\\\").replace("\r\n", "\n").replace("\r", "\n").replace(
            "\n", "\\n").replace(";", "\\;").replace(",", "\\,")

    def stamp(value):
        return dt.datetime.fromisoformat(value.replace("Z", "+00:00")).astimezone(
            dt.timezone.utc).strftime("%Y%m%dT%H%M%SZ")

    lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//DLUT CPC//Contest Reminders//ZH-CN",
             "CALSCALE:GREGORIAN", "X-WR-CALNAME:DLUT CPC 比赛提醒", "X-WR-TIMEZONE:Asia/Shanghai"]
    for item in items:
        if item.get("entryType") == "directory":
            continue
        for key, suffix, prefix in (("startAt", "start", ""), ("registrationDeadline", "registration", "报名截止 · ")):
            if not item[key]:
                continue
            lines.extend(["BEGIN:VEVENT", f"UID:dlut-cpc-contest-{item['id']}-{suffix}@dlut-cpc",
                          f"DTSTAMP:{stamp(item['updatedAt'])}", f"LAST-MODIFIED:{stamp(item['updatedAt'])}",
                          f"SEQUENCE:{item['version']}", f"DTSTART:{stamp(item[key])}",
                          "SUMMARY:" + escape(prefix + item["title"]), "URL:" + item["url"],
                          "DESCRIPTION:" + escape(item["recommendation"] + "\n" + item["url"]),
                          "STATUS:" + ("CANCELLED" if item["cancelled"] else "CONFIRMED")])
            if suffix == "start" and item["endAt"]:
                lines.append("DTEND:" + stamp(item["endAt"]))
            if not item["cancelled"]:
                lines.extend(["BEGIN:VALARM", "TRIGGER:-PT30M", "ACTION:DISPLAY",
                              "DESCRIPTION:" + escape(prefix + item["title"]), "END:VALARM"])
            lines.append("END:VEVENT")
    lines.append("END:VCALENDAR")
    folded = []
    for line in lines:
        part = ""
        for character in line:
            if len((part + character).encode("utf-8")) > 75:
                folded.append(part)
                part = " "
            part += character
        folded.append(part)
    return ("\r\n".join(folded) + "\r\n").encode("utf-8")
