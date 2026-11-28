"""
NonsenseChat Desktop — Python 3.14 Engine Sidecar
Handles:
  1. SQLite FTS5 Local Cache & Instant Full-Text Search
  2. High-Speed Pillow Media Optimizer (Stickers 512x512, Custom Emoji 128x128, Screenshots)
  3. Telegram Desktop-style Chat Export (HTML / JSON) & AES-256-GCM Encrypted Vault (.ncvault)
"""

import base64
import html
import io
import json
import os
import sqlite3
import sys
import traceback
from datetime import datetime
from typing import Any, Dict, List, Optional

try:
    from PIL import Image, ImageDraw, ImageGrab, ImageOps
    HAS_PILLOW = True
except Exception:
    HAS_PILLOW = False

try:
    from cryptography.hazmat.primitives import hashes
    from cryptography.hazmat.primitives.ciphers.aead import AESGCM
    from cryptography.hazmat.primitives.kdf.pbkdf2 import PBKDF2HMAC
    HAS_CRYPTO = True
except Exception:
    HAS_CRYPTO = False


DATA_ROOT = os.environ.get(
    "NC_DATA_DIR",
    os.path.join(os.environ.get("APPDATA", os.path.expanduser("~")), "NonsenseChat"),
)
CACHE_DIR = os.path.join(DATA_ROOT, "cache")
DB_PATH = os.path.join(CACHE_DIR, "nc_cache.db")


def ensure_db() -> sqlite3.Connection:
    os.makedirs(CACHE_DIR, exist_ok=True)
    conn = sqlite3.connect(DB_PATH, check_same_thread=False)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA journal_mode=WAL;")
    conn.execute("PRAGMA synchronous=NORMAL;")
    conn.executescript(
        """
        CREATE TABLE IF NOT EXISTS chats (
            id TEXT PRIMARY KEY,
            type TEXT,
            name TEXT,
            last_msg TEXT,
            last_msg_at INTEGER DEFAULT 0,
            raw_json TEXT
        );
        CREATE TABLE IF NOT EXISTS messages (
            id TEXT NOT NULL,
            chat_id TEXT NOT NULL,
            author TEXT,
            uid TEXT,
            type TEXT,
            text TEXT,
            at_ms INTEGER DEFAULT 0,
            raw_json TEXT,
            PRIMARY KEY (chat_id, id)
        );
        CREATE VIRTUAL TABLE IF NOT EXISTS messages_fts USING fts5(
            msg_id UNINDEXED,
            chat_id UNINDEXED,
            author,
            text,
            tokenize='unicode61'
        );
        CREATE INDEX IF NOT EXISTS idx_messages_chat_at ON messages(chat_id, at_ms DESC);
        """
    )
    conn.commit()
    return conn


DB_CONN = ensure_db()


def emit(obj: Dict[str, Any]) -> None:
    sys.stdout.write(json.dumps(obj, ensure_ascii=False) + "\n")
    sys.stdout.flush()


def decode_data_url(data_url: str) -> bytes:
    if "," in data_url and data_url.startswith("data:"):
        _, b64 = data_url.split(",", 1)
        return base64.b64decode(b64)
    if os.path.exists(data_url):
        with open(data_url, "rb") as f:
            return f.read()
    return base64.b64decode(data_url)


def encode_data_url(raw: bytes, mime: str) -> str:
    return f"data:{mime};base64," + base64.b64encode(raw).decode("ascii")


def strip_html(raw: Optional[str]) -> str:
    if not raw:
        return ""
    import re
    txt = re.sub(r"<br\s*/?>", "\n", str(raw), flags=re.IGNORECASE)
    txt = re.sub(r"<[^>]+>", "", txt)
    return html.unescape(txt).strip()


def cmd_status(_params: Dict[str, Any]) -> Dict[str, Any]:
    msg_count = DB_CONN.execute("SELECT COUNT(*) FROM messages").fetchone()[0]
    chat_count = DB_CONN.execute("SELECT COUNT(*) FROM chats").fetchone()[0]
    db_size = os.path.getsize(DB_PATH) if os.path.exists(DB_PATH) else 0
    return {
        "engine": f"Python {sys.version.split()[0]} (SQLite FTS5 + Pillow + AES-256-GCM)",
        "pid": os.getpid(),
        "hasPillow": HAS_PILLOW,
        "hasCrypto": HAS_CRYPTO,
        "dbPath": DB_PATH,
        "dbBytes": db_size,
        "cachedChats": chat_count,
        "cachedMessages": msg_count,
    }


def cmd_cache_chats(params: Dict[str, Any]) -> Dict[str, Any]:
    chats = params.get("chats") or []
    cur = DB_CONN.cursor()
    for c in chats:
        cid = str(c.get("id") or "")
        if not cid:
            continue
        cur.execute(
            """
            INSERT INTO chats(id, type, name, last_msg, last_msg_at, raw_json)
            VALUES (?, ?, ?, ?, ?, ?)
            ON CONFLICT(id) DO UPDATE SET
                type=excluded.type,
                name=excluded.name,
                last_msg=excluded.last_msg,
                last_msg_at=excluded.last_msg_at,
                raw_json=excluded.raw_json
            """,
            (
                cid,
                str(c.get("type") or "dm"),
                str(c.get("name") or ""),
                strip_html(c.get("lastMsg")),
                int(c.get("lastMsgAt") or 0),
                json.dumps(c, ensure_ascii=False),
            ),
        )
    DB_CONN.commit()
    return {"synced": len(chats)}


def cmd_cache_messages(params: Dict[str, Any]) -> Dict[str, Any]:
    chat_id = str(params.get("chatId") or "")
    msgs = params.get("messages") or []
    if not chat_id or not msgs:
        return {"synced": 0}
    cur = DB_CONN.cursor()
    synced = 0
    for m in msgs:
        mid = str(m.get("id") or "")
        if not mid:
            continue
        author = str(m.get("author") or "")
        uid = str(m.get("uid") or "")
        mtype = str(m.get("type") or "text")
        clean_text = strip_html(m.get("text") or m.get("caption") or "")
        at_ms = int(m.get("at") or m.get("_atMs") or m.get("timestamp") or 0)

        # Strip huge base64 payloads from offline search cache JSON if > 200KB
        slim = dict(m)
        for heavy_key in ("photoUrl", "fileUrl", "audioUrl", "voiceUrl", "stickerUrl"):
            v = slim.get(heavy_key)
            if isinstance(v, str) and len(v) > 220000 and v.startswith("data:"):
                slim[heavy_key] = "[cached-media]"

        cur.execute(
            """
            INSERT INTO messages(id, chat_id, author, uid, type, text, at_ms, raw_json)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(chat_id, id) DO UPDATE SET
                author=excluded.author,
                type=excluded.type,
                text=excluded.text,
                at_ms=excluded.at_ms,
                raw_json=excluded.raw_json
            """,
            (mid, chat_id, author, uid, mtype, clean_text, at_ms, json.dumps(slim, ensure_ascii=False)),
        )
        cur.execute("DELETE FROM messages_fts WHERE chat_id=? AND msg_id=?", (chat_id, mid))
        if clean_text:
            cur.execute(
                "INSERT INTO messages_fts(msg_id, chat_id, author, text) VALUES (?, ?, ?, ?)",
                (mid, chat_id, author, clean_text),
            )
        synced += 1
    DB_CONN.commit()
    return {"synced": synced}


def cmd_search_messages(params: Dict[str, Any]) -> Dict[str, Any]:
    query = str(params.get("query") or "").strip()
    chat_id = str(params.get("chatId") or "").strip()
    limit = max(1, min(100, int(params.get("limit") or 40)))
    if not query:
        return {"hits": []}

    # Build safe FTS5 prefix tokens
    tokens = [t.replace('"', "") for t in query.split() if t.strip()]
    fts_expr = " AND ".join(f'"{t}"*' for t in tokens) if tokens else ""

    rows: List[sqlite3.Row] = []
    if fts_expr:
        try:
            sql = """
                SELECT m.id, m.chat_id, m.author, m.uid, m.type, m.text, m.at_ms, c.name AS chat_name
                FROM messages_fts f
                JOIN messages m ON m.chat_id = f.chat_id AND m.id = f.msg_id
                LEFT JOIN chats c ON c.id = m.chat_id
                WHERE messages_fts MATCH ?
            """
            args: List[Any] = [fts_expr]
            if chat_id:
                sql += " AND m.chat_id = ?"
                args.append(chat_id)
            sql += " ORDER BY m.at_ms DESC LIMIT ?"
            args.append(limit)
            rows = DB_CONN.execute(sql, args).fetchall()
        except Exception:
            rows = []

    if not rows:
        like_q = f"%{query}%"
        sql = """
            SELECT m.id, m.chat_id, m.author, m.uid, m.type, m.text, m.at_ms, c.name AS chat_name
            FROM messages m
            LEFT JOIN chats c ON c.id = m.chat_id
            WHERE m.text LIKE ?
        """
        args = [like_q]
        if chat_id:
            sql += " AND m.chat_id = ?"
            args.append(chat_id)
        sql += " ORDER BY m.at_ms DESC LIMIT ?"
        args.append(limit)
        rows = DB_CONN.execute(sql, args).fetchall()

    hits = [
        {
            "id": r["id"],
            "chatId": r["chat_id"],
            "chatName": r["chat_name"] or "",
            "author": r["author"] or "",
            "uid": r["uid"] or "",
            "type": r["type"] or "text",
            "text": r["text"] or "",
            "atMs": r["at_ms"] or 0,
        }
        for r in rows
    ]
    return {"hits": hits}


def cmd_get_cached_messages(params: Dict[str, Any]) -> Dict[str, Any]:
    chat_id = str(params.get("chatId") or "")
    limit = max(1, min(300, int(params.get("limit") or 100)))
    if not chat_id:
        return {"messages": []}
    rows = DB_CONN.execute(
        "SELECT raw_json FROM messages WHERE chat_id=? ORDER BY at_ms DESC LIMIT ?",
        (chat_id, limit),
    ).fetchall()
    msgs = [json.loads(r["raw_json"]) for r in reversed(rows)]
    return {"messages": msgs}


def cmd_clear_cache(_params: Dict[str, Any]) -> Dict[str, Any]:
    DB_CONN.executescript("DELETE FROM messages; DELETE FROM messages_fts; DELETE FROM chats; VACUUM;")
    return {"cleared": True}


def cmd_optimize_image(params: Dict[str, Any]) -> Dict[str, Any]:
    if not HAS_PILLOW:
        raise RuntimeError("Pillow is not installed")
    src = str(params.get("source") or "")
    kind = str(params.get("kind") or "photo")  # photo | sticker | custom_emoji | story | avatar
    raw = decode_data_url(src)
    img = ImageOps.exif_transpose(Image.open(io.BytesIO(raw)))

    if kind == "sticker":
        img = img.convert("RGBA")
        img.thumbnail((512, 512), Image.Resampling.LANCZOS)
        out = io.BytesIO()
        img.save(out, format="WEBP", quality=88, method=5)
        return {"dataUrl": encode_data_url(out.getvalue(), "image/webp"), "width": img.width, "height": img.height}

    if kind == "custom_emoji":
        img = img.convert("RGBA")
        side = min(img.width, img.height)
        left = (img.width - side) // 2
        top = (img.height - side) // 2
        img = img.crop((left, top, left + side, top + side)).resize((128, 128), Image.Resampling.LANCZOS)
        # Soft rounded corners for Telegram custom emoji look
        mask = Image.new("L", (128, 128), 0)
        draw = ImageDraw.Draw(mask)
        draw.rounded_rectangle([(0, 0), (127, 127)], radius=28, fill=255)
        img.putalpha(mask)
        out = io.BytesIO()
        img.save(out, format="WEBP", quality=90)
        return {"dataUrl": encode_data_url(out.getvalue(), "image/webp"), "width": 128, "height": 128}

    max_dim = 1080 if kind == "story" else 512 if kind == "avatar" else 1440
    img = img.convert("RGB")
    img.thumbnail((max_dim, max_dim), Image.Resampling.LANCZOS)
    out = io.BytesIO()
    img.save(out, format="JPEG", quality=86, optimize=True)
    return {"dataUrl": encode_data_url(out.getvalue(), "image/jpeg"), "width": img.width, "height": img.height}


def cmd_capture_screenshot(_params: Dict[str, Any]) -> Dict[str, Any]:
    if not HAS_PILLOW:
        raise RuntimeError("Pillow ImageGrab unavailable")
    shot = ImageGrab.grab(all_screens=False)
    shot.thumbnail((1600, 1600), Image.Resampling.LANCZOS)
    out = io.BytesIO()
    shot.convert("RGB").save(out, format="JPEG", quality=88, optimize=True)
    return {
        "dataUrl": encode_data_url(out.getvalue(), "image/jpeg"),
        "width": shot.width,
        "height": shot.height,
        "fileName": f"screenshot_{datetime.now().strftime('%Y%m%d_%H%M%S')}.jpg",
    }


def _derive_aes_key(password: str, salt: bytes) -> bytes:
    kdf = PBKDF2HMAC(
        algorithm=hashes.SHA256(),
        length=32,
        salt=salt,
        iterations=310000,
    )
    return kdf.derive(password.encode("utf-8"))


def cmd_export_chat(params: Dict[str, Any]) -> Dict[str, Any]:
    out_path = str(params.get("outPath") or "")
    fmt = str(params.get("format") or "html").lower()  # html | json | ncvault
    chat_name = str(params.get("chatName") or "NonsenseChat Export")
    messages = params.get("messages") or []
    password = str(params.get("password") or "")
    if not out_path:
        raise ValueError("Missing outPath")

    exported_at = datetime.now().strftime("%Y-%m-%d %H:%M:%S")
    clean_items = []
    for m in messages:
        at_ms = int(m.get("at") or m.get("_atMs") or m.get("timestamp") or 0)
        ts_str = datetime.fromtimestamp(at_ms / 1000.0).strftime("%d.%m.%Y %H:%M") if at_ms else ""
        clean_items.append(
            {
                "id": m.get("id", ""),
                "author": m.get("author", "Пользователь"),
                "type": m.get("type", "text"),
                "text": strip_html(m.get("text") or m.get("caption") or ""),
                "timestamp": at_ms,
                "date": ts_str,
            }
        )

    if fmt == "json":
        payload = {
            "app": "NonsenseChat Desktop v3.0",
            "chatName": chat_name,
            "exportedAt": exported_at,
            "count": len(clean_items),
            "messages": clean_items,
        }
        with open(out_path, "w", encoding="utf-8") as f:
            json.dump(payload, f, ensure_ascii=False, indent=2)
        return {"outPath": out_path, "count": len(clean_items), "format": "json"}

    if fmt == "ncvault":
        if not HAS_CRYPTO:
            raise RuntimeError("cryptography library unavailable")
        if len(password) < 3:
            raise ValueError("Пароль должен быть не менее 3 символов")
        salt = os.urandom(16)
        nonce = os.urandom(12)
        key = _derive_aes_key(password, salt)
        aesgcm = AESGCM(key)
        plain = json.dumps(
            {
                "app": "NonsenseChat Encrypted Archive",
                "chatName": chat_name,
                "exportedAt": exported_at,
                "messages": clean_items,
            },
            ensure_ascii=False,
        ).encode("utf-8")
        cipher = aesgcm.encrypt(nonce, plain, b"NCVAULT_V1")
        envelope = {
            "magic": "NCVAULT_V1",
            "kdf": "PBKDF2-HMAC-SHA256-310000",
            "salt": base64.b64encode(salt).decode("ascii"),
            "nonce": base64.b64encode(nonce).decode("ascii"),
            "ciphertext": base64.b64encode(cipher).decode("ascii"),
        }
        with open(out_path, "w", encoding="utf-8") as f:
            json.dump(envelope, f, ensure_ascii=False)
        return {"outPath": out_path, "count": len(clean_items), "format": "ncvault"}

    # Styled Telegram Desktop-like standalone HTML export
    rows_html = []
    for it in clean_items:
        rows_html.append(
            f'<div class="msg"><div class="meta"><b>{html.escape(str(it["author"]))}</b>'
            f'<span>{html.escape(str(it["date"]))} · {html.escape(str(it["type"]))}</span></div>'
            f'<div class="body">{html.escape(str(it["text"]) or "[" + str(it["type"]) + "]").replace(chr(10), "<br/>")}</div></div>'
        )
    doc = f"""<!DOCTYPE html>
<html lang="ru">
<head>
<meta charset="UTF-8" />
<title>{html.escape(chat_name)} — NonsenseChat Export</title>
<style>
  body {{ margin:0; padding:28px; background:#090d16; color:#f1f5f9; font-family:'Segoe UI',system-ui,sans-serif; }}
  .wrap {{ max-width:860px; margin:0 auto; }}
  .head {{ background:rgba(20,30,50,.85); border:1px solid rgba(255,255,255,.12); border-radius:20px; padding:20px 24px; margin-bottom:18px; }}
  .head h1 {{ margin:0 0 6px; font-size:22px; }}
  .sub {{ color:#94a3b8; font-size:13px; }}
  .msg {{ background:rgba(16,25,44,.78); border:1px solid rgba(255,255,255,.08); border-radius:16px; padding:12px 16px; margin-bottom:10px; }}
  .meta {{ display:flex; justify-content:space-between; margin-bottom:6px; font-size:12.5px; color:#60a5fa; }}
  .meta span {{ color:#94a3b8; font-weight:400; }}
  .body {{ font-size:14.5px; line-height:1.45; word-break:break-word; }}
</style>
</head>
<body>
<div class="wrap">
  <div class="head">
    <h1>{html.escape(chat_name)}</h1>
    <div class="sub">Экспорт NonsenseChat Desktop · {html.escape(exported_at)} · Сообщений: {len(clean_items)}</div>
  </div>
  {''.join(rows_html)}
</div>
</body>
</html>"""
    with open(out_path, "w", encoding="utf-8") as f:
        f.write(doc)
    return {"outPath": out_path, "count": len(clean_items), "format": "html"}


def cmd_import_encrypted_chat(params: Dict[str, Any]) -> Dict[str, Any]:
    if not HAS_CRYPTO:
        raise RuntimeError("cryptography library unavailable")
    in_path = str(params.get("inPath") or "")
    password = str(params.get("password") or "")
    if not in_path or not os.path.exists(in_path):
        raise ValueError("Файл архива не найден")
    with open(in_path, "r", encoding="utf-8") as f:
        env = json.load(f)
    if env.get("magic") != "NCVAULT_V1":
        raise ValueError("Неизвестный формат файла .ncvault")
    salt = base64.b64decode(env["salt"])
    nonce = base64.b64decode(env["nonce"])
    cipher = base64.b64decode(env["ciphertext"])
    key = _derive_aes_key(password, salt)
    plain = AESGCM(key).decrypt(nonce, cipher, b"NCVAULT_V1")
    return json.loads(plain.decode("utf-8"))


HANDLERS = {
    "status": cmd_status,
    "ping": cmd_status,
    "cache_chats": cmd_cache_chats,
    "cache_messages": cmd_cache_messages,
    "search_messages": cmd_search_messages,
    "get_cached_messages": cmd_get_cached_messages,
    "clear_cache": cmd_clear_cache,
    "optimize_image": cmd_optimize_image,
    "capture_screenshot": cmd_capture_screenshot,
    "export_chat": cmd_export_chat,
    "import_encrypted_chat": cmd_import_encrypted_chat,
}


def main() -> None:
    emit({"event": "ready", **cmd_status({})})
    for raw in sys.stdin:
        line = raw.strip()
        if not line:
            continue
        req_id = ""
        try:
            req = json.loads(line)
            req_id = str(req.get("id") or "")
            method = str(req.get("method") or "")
            params = req.get("params") or {}
            if method == "quit":
                emit({"id": req_id, "ok": True, "result": {"bye": True}})
                break
            fn = HANDLERS.get(method)
            if not fn:
                emit({"id": req_id, "ok": False, "error": f"unknown method: {method}"})
            else:
                res = fn(params)
                emit({"id": req_id, "ok": True, "result": res})
        except Exception as exc:
            emit(
                {
                    "id": req_id,
                    "ok": False,
                    "error": str(exc),
                    "trace": traceback.format_exc(limit=3),
                }
            )


if __name__ == "__main__":
    main()
