
from flask import Blueprint, request, jsonify, session
from werkzeug.security import generate_password_hash, check_password_hash
from pathlib import Path
import sqlite3

origin_auth = Blueprint("origin_auth", __name__, url_prefix="/api/origin-auth")
DB = Path(__file__).resolve().parent / "origin_users.sqlite3"

def connect():
    db = sqlite3.connect(DB)
    db.execute(
        "CREATE TABLE IF NOT EXISTS users "
        "(id INTEGER PRIMARY KEY, name TEXT NOT NULL, "
        "email TEXT UNIQUE NOT NULL, password TEXT NOT NULL)"
    )
    return db

@origin_auth.before_request
def protect():
    if request.method == "POST":
        if request.headers.get("X-Palma-Auth") != "1":
            return jsonify(error="Invalid request"), 403

@origin_auth.get("/status")
def status():
    return jsonify(authenticated=bool(session.get("origin_user_id")))

@origin_auth.post("/signup")
def signup():
    data = request.get_json(silent=True) or {}
    name = str(data.get("name", "")).strip()
    email = str(data.get("email", "")).strip().lower()
    password = str(data.get("password", ""))

    if not name or len(name) > 100 or "@" not in email or len(email) > 254:
        return jsonify(error="Enter a valid name and email."), 400

    if not 8 <= len(password) <= 128:
        return jsonify(error="Use 8 to 128 password characters."), 400

    db = connect()
    try:
        cursor = db.execute(
            "INSERT INTO users(name,email,password) VALUES(?,?,?)",
            (name, email, generate_password_hash(password))
        )
        db.commit()
        session.pop("biometric_admin", None)
        session.pop("admin_csrf_token", None)
        session["origin_user_id"] = cursor.lastrowid
        return jsonify(success=True)
    except sqlite3.IntegrityError:
        return jsonify(error="Email already registered."), 409
    finally:
        db.close()

@origin_auth.post("/login")
def login():
    data = request.get_json(silent=True) or {}
    email = str(data.get("email", "")).strip().lower()
    password = str(data.get("password", ""))

    if len(email) > 254 or len(password) > 128:
        return jsonify(error="Invalid credentials."), 401

    db = connect()
    try:
        user = db.execute(
            "SELECT id,password FROM users WHERE email=?",
            (email,)
        ).fetchone()
    finally:
        db.close()

    if not user or not check_password_hash(user[1], password):
        return jsonify(error="Incorrect email or password."), 401

    session.pop("biometric_admin", None)
    session.pop("admin_csrf_token", None)
    session["origin_user_id"] = user[0]
    return jsonify(success=True)

@origin_auth.post("/logout")
def logout():
    session.pop("origin_user_id", None)
    session.pop("biometric_admin", None)
    session.pop("admin_csrf_token", None)
    return jsonify(success=True)


# PALMA_ACCESS_CONTROL_V1
@origin_auth.before_app_request
def require_palma_login():
    path = request.path

    protected = (
        path.startswith("/api/biometric/")
        or path.startswith("/api/oracle/")
        or path in (
            "/api/analyze",
            "/api/chat",
            "/api/fun-reading",
            "/api/session/clear"
        )
    )

    if protected and not session.get("origin_user_id"):
        return jsonify(error="Please log in to PALMA first."), 401
