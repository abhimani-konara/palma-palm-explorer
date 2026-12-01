"""Consent-gated two-photo Gemini visual Q&A within PALMA Oracle Chat.

No raw photos are retained in application state or saved to disk. Short-lived
in-memory context contains only the generated textual Gemini interpretation.
"""
from collections import OrderedDict
import os
import re
import secrets
import time

from flask import Blueprint, current_app, jsonify, request
from gemini_photo import _prepare_photo
import requests

oracle_photo_bp = Blueprint('oracle_photo_chat', __name__)
_SESSIONS = OrderedDict()
_TTL = 30 * 60
_MAX_SESSIONS = 12
_MAX_IMAGE_BYTES = 8 * 1024 * 1024


def _expire():
    cutoff = time.monotonic() - _TTL
    for token in list(_SESSIONS):
        if _SESSIONS[token]['created'] < cutoff:
            del _SESSIONS[token]


def _guard():
    """Do not allow an arbitrary website to POST photos to a local PALMA server."""
    if request.remote_addr not in ('127.0.0.1', '::1'):
        return 'Photo chat is available only from the local PALMA server.'
    if request.headers.get('X-PALMA-Photo-Chat') != '1':
        return 'Photo-chat request header missing. Refresh the local website.'
    origin = request.headers.get('Origin')
    if origin:
        from urllib.parse import urlsplit
        try:
            u = urlsplit(origin)
            host = request.host.split(':')[0].lower()
            if u.scheme not in ('http', 'https') or u.hostname not in ('127.0.0.1', 'localhost') or u.hostname != host:
                return 'Request origin is not allowed.'
            if u.netloc != request.host:
                return 'Request origin does not match the PALMA server.'
        except ValueError:
            return 'Invalid request origin.'
    return None


def _gemini_call(parts, guidance):
    if os.getenv('LLM_PROVIDER', '').strip().lower() != 'gemini':
        raise RuntimeError('Gemini is not selected in .env (set LLM_PROVIDER=gemini).')
    api_key = os.getenv('GEMINI_API_KEY', '').strip()
    if not api_key:
        raise RuntimeError('GEMINI_API_KEY is not configured in .env.')
    model = os.getenv('GEMINI_MODEL', 'gemini-2.5-flash').strip()
    if not re.fullmatch(r'[a-zA-Z0-9._-]+', model):
        raise ValueError('Invalid Gemini model configuration.')
    payload = {
        'systemInstruction': {'parts': [{'text': guidance}]},
        'contents': [{'role': 'user', 'parts': parts}],
        'generationConfig': {'temperature': 0.45},
    }
    response = requests.post(
        f'https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent',
        headers={'x-goog-api-key': api_key, 'Content-Type': 'application/json'},
        json=payload,
        timeout=75,
    )
    response.raise_for_status()
    data = response.json()
    text = '\n'.join(
        part.get('text', '')
        for cand in data.get('candidates', [])
        for part in cand.get('content', {}).get('parts', [])
        if isinstance(part.get('text'), str)
    ).strip()
    if not text:
        raise RuntimeError('Gemini did not return a readable answer. Check provider/model/quota.')
    return text


_GUIDANCE = (
    'You are PALMA Oracle, an educational traditional palmistry visual assistant. '
    'For the first question you receive two distinct photos explicitly labeled LEFT and RIGHT. '
    'Examine BOTH actual photos and answer the user question based on visible evidence. '
    'Discuss visible palm creases, directions, folds and texture as conditional traditional symbols. '
    'Explain what you can and cannot see, distinguish left versus right and never invent unseen features. '
    'Heart/head/life/fate line names are unverified cultural labels, not proven image classifications. '
    'Palmistry is cultural entertainment, NOT science; do not state exact predictions or facts about '
    'health, lifespan, wealth, relationships, personality, sex, age, or future outcomes. '
    'Respond naturally to the user language and question. Include a concise caveat. '
    'Do not identify any person in the pictures.'
)


@oracle_photo_bp.post('/api/oracle/photo-chat')
def photo_chat():
    guard = _guard()
    if guard:
        return jsonify(error=guard), 403
    if request.form.get('consent') != 'yes':
        return jsonify(error='Please explicitly consent before sending both photos to Google Gemini.'), 400
    question = str(request.form.get('message', '')).strip()
    if not question or len(question) > 1200:
        return jsonify(error='Enter a question (1–1200 characters).'), 400
    photos = {}
    for side in ('left', 'right'):
        f = request.files.get(side)
        if not f or not f.filename or not re.search(r'\.(?:jpg|jpeg|png)$', f.filename, re.I):
            return jsonify(error=f'Attach a valid JPG/PNG {side.upper()} palm photo.'), 400
        raw = f.read(_MAX_IMAGE_BYTES + 1)
        if not raw or len(raw) > _MAX_IMAGE_BYTES:
            return jsonify(error=f'{side.title()} photo must be under 8 MB.'), 413
        try:
            photos[side] = _prepare_photo(raw)
        except Exception:
            return jsonify(error=f'{side.title()} photo is unreadable or too large.'), 400
    try:
        response = _gemini_call(
            [
                {'text': 'PHOTO 1: LEFT PALM (inspect the actual photograph)'}, photos['left'],
                {'text': 'PHOTO 2: RIGHT PALM (inspect the actual photograph)'}, photos['right'],
                {'text': 'User question: ' + question},
            ],
            _GUIDANCE,
        )
    except (requests.RequestException, RuntimeError, ValueError) as exc:
        current_app.logger.warning('Oracle photo chat failed: %s', type(exc).__name__)
        if isinstance(exc, RuntimeError) or isinstance(exc, ValueError):
            return jsonify(error=str(exc)), 503
        return jsonify(error='Gemini photo analysis unavailable. Check your internet, API quota, selected model and key.'), 503
    token = secrets.token_urlsafe(26)
    _expire()
    _SESSIONS[token] = {'created': time.monotonic(), 'first_question': question, 'reading': response, 'history': []}
    while len(_SESSIONS) > _MAX_SESSIONS:
        _SESSIONS.popitem(last=False)
    return jsonify(ok=True, answer=response, mode='gemini-vision', session_id=token)


@oracle_photo_bp.post('/api/oracle/photo-chat/followup')
def photo_followup():
    guard = _guard()
    if guard:
        return jsonify(error=guard), 403
    data = request.get_json(silent=True) or {}
    if not isinstance(data, dict):
        return jsonify(error='Invalid JSON body.'), 400
    sid = data.get('session_id', '')
    if not isinstance(sid, str):
        return jsonify(error='Invalid session.'), 400
    _expire()
    if sid not in _SESSIONS:
        return jsonify(error='Photo-chat session expired. Attach both palms again.'), 404
    message = str(data.get('message', '')).strip()
    if not message or len(message) > 1200:
        return jsonify(error='Enter a question (1–1200 characters).'), 400
    item = _SESSIONS[sid]
    history = item['history'][-6:]
    guidance = _GUIDANCE + (
        ' For this follow-up there are NO raw images in the request. Ground every visual assertion ONLY '
        'in the ORIGINAL GEMINI VISION READING supplied as text. If that text does not establish a feature, say so.'
    )
    parts = [{'text': (
        'ORIGINAL QUESTION: ' + item['first_question'] + '\n'
        'ORIGINAL VISUAL READING BY GEMINI:\n' + item['reading'][:9000] + '\n'
        'RECENT MESSAGES:\n' + '\n'.join(history) + '\n'
        'FOLLOW-UP QUESTION: ' + message
    )}]
    try:
        text = _gemini_call(parts, guidance)
    except (requests.RequestException, RuntimeError, ValueError) as exc:
        current_app.logger.warning('Oracle followup failed: %s', type(exc).__name__)
        if isinstance(exc, RuntimeError) or isinstance(exc, ValueError):
            return jsonify(error=str(exc)), 503
        return jsonify(error='Gemini follow-up unavailable. Check your connection and model quota.'), 503
    item['history'].extend(['USER: ' + message[:1000], 'ASSISTANT: ' + text[:1400]])
    item['history'] = item['history'][-6:]
    return jsonify(ok=True, answer=text, mode='gemini-followup')


@oracle_photo_bp.post('/api/oracle/photo-chat/clear')
def photo_clear():
    guard = _guard()
    if guard:
        return jsonify(error=guard), 403
    data = request.get_json(silent=True) or {}
    sid = data.get('session_id') if isinstance(data, dict) else None
    if isinstance(sid, str):
        _SESSIONS.pop(sid, None)
    return jsonify(ok=True)
