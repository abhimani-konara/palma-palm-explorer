"""PALMA auth regression tests (run with python -m unittest test_palma_auth.py)."""
import os
import unittest
from unittest.mock import patch
from flask import Flask
from werkzeug.security import generate_password_hash
from admin_auth import admin_bp
from origin_auth import origin_auth

class AuthFlowTest(unittest.TestCase):
    def setUp(self):
        self.app = Flask(__name__)
        self.app.config.update(SECRET_KEY='local-test-key-not-for-production', TESTING=True)
        self.app.register_blueprint(origin_auth)
        self.app.register_blueprint(admin_bp)
        self.client = self.app.test_client()

    def test_admin_logout_preserves_main_login_and_restores_panel(self):
        with self.client.session_transaction() as s:
            s['origin_user_id'] = 42
        check = self.client.get('/api/biometric/admin/session')
        self.assertEqual(check.status_code, 200)
        token = check.json['csrf_token']
        with patch.dict(os.environ, {'PALMA_ADMIN_PASSWORD_HASH': generate_password_hash('test-admin-password')}):
            r = self.client.post('/api/biometric/admin/login', json={'password':'test-admin-password'}, headers={'X-CSRF-Token': token})
        self.assertEqual(r.status_code, 200)
        self.assertTrue(r.json['authenticated'])
        token = r.json['csrf_token']
        r = self.client.post('/api/biometric/admin/logout', headers={'X-CSRF-Token': token})
        self.assertEqual(r.status_code, 200)
        self.assertFalse(r.json['authenticated'])
        self.assertTrue(self.client.get('/api/origin-auth/status').json['authenticated'])
        r = self.client.get('/api/biometric/admin/session')
        self.assertEqual(r.status_code, 200)
        self.assertFalse(r.json['authenticated'])
        self.assertTrue(r.json['csrf_token'])

    def test_main_logout_clears_both_sessions(self):
        with self.client.session_transaction() as s:
            s['origin_user_id'] = 42
            s['biometric_admin'] = True
            s['admin_csrf_token'] = 'test-token'
        r = self.client.post('/api/origin-auth/logout', headers={'X-Palma-Auth':'1'})
        self.assertEqual(r.status_code, 200)
        self.assertFalse(self.client.get('/api/origin-auth/status').json['authenticated'])
        self.assertEqual(self.client.get('/api/biometric/admin/session').status_code, 401)
        with self.client.session_transaction() as s:
            self.assertNotIn('biometric_admin',s)
            self.assertNotIn('admin_csrf_token',s)

if __name__ == '__main__':
    unittest.main()
