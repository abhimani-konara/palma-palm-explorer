"""Local-only, network-free regression tests for Oracle two-photo chat."""
import io
import unittest
from unittest.mock import patch
from flask import Flask
import oracle_photo_chat as module


class OraclePhotoChatTests(unittest.TestCase):
    def setUp(self):
        module._SESSIONS.clear()
        app = Flask('oracle-photo-chat-tests')
        app.register_blueprint(module.oracle_photo_bp)
        app.testing = True
        self.client = app.test_client()
        self.headers = {'X-PALMA-Photo-Chat': '1', 'Origin': 'http://localhost'}

    def tearDown(self):
        module._SESSIONS.clear()

    @staticmethod
    def form(left=b'left-sample', right=b'right-sample', consent='yes'):
        return {
            'message': 'Compare the visible palm lines in both photos.',
            'left': (io.BytesIO(left), 'left.jpg'),
            'right': (io.BytesIO(right), 'right.jpg'),
            'consent': consent,
        }

    def test_consent_is_required_before_any_gemini_call(self):
        with patch.object(module, '_gemini_call') as call:
            response = self.client.post('/api/oracle/photo-chat', data=self.form(consent='no'),
                                        headers=self.headers)
            self.assertEqual(response.status_code, 400)
            call.assert_not_called()

    def test_both_images_reach_gemini_with_distinct_labels(self):
        with patch.object(module, '_prepare_photo', side_effect=lambda data: {'inline_data': {'data': data.decode()}}), \
             patch.object(module, '_gemini_call', return_value='LEFT: creases. RIGHT: lines. Uncertain.') as call:
            response = self.client.post('/api/oracle/photo-chat', data=self.form(), headers=self.headers)
            self.assertEqual(response.status_code, 200, response.json)
            self.assertEqual(response.json['mode'], 'gemini-vision')
            parts = call.call_args.args[0]
            self.assertEqual(parts[1]['inline_data']['data'], 'left-sample')
            self.assertEqual(parts[3]['inline_data']['data'], 'right-sample')
            self.assertIn('LEFT', parts[0]['text'])
            self.assertIn('RIGHT', parts[2]['text'])
            self.assertTrue(response.json['session_id'])

    def test_followup_uses_text_reading_and_does_not_resend_images(self):
        with patch.object(module, '_prepare_photo', side_effect=lambda data: {'inline_data': {'data': data.decode()}}), \
             patch.object(module, '_gemini_call', side_effect=['Real visual reading', 'Text follow-up answer']) as call:
            result = self.client.post('/api/oracle/photo-chat', data=self.form(), headers=self.headers)
            self.assertEqual(result.status_code, 200)
            token = result.json['session_id']
            follow = self.client.post('/api/oracle/photo-chat/followup', headers=self.headers,
                                      json={'session_id': token, 'message': 'What was different? '})
            self.assertEqual(follow.status_code, 200, follow.json)
            parts = call.call_args.args[0]
            self.assertEqual(len(parts), 1)
            self.assertIn('Real visual reading', parts[0]['text'])
            self.assertNotIn('inline_data', str(parts))

    def test_invalid_origin_rejected(self):
        response = self.client.post('/api/oracle/photo-chat', data=self.form(),
                                    headers={'X-PALMA-Photo-Chat': '1', 'Origin': 'https://evil.example'})
        self.assertEqual(response.status_code, 403)

    def test_session_clear_revokes_followup(self):
        with patch.object(module, '_prepare_photo', return_value={'inline_data': {'data': 'sample'}}), \
             patch.object(module, '_gemini_call', return_value='Real visual reading'):
            result = self.client.post('/api/oracle/photo-chat', data=self.form(), headers=self.headers)
            token = result.json['session_id']
            cleared = self.client.post('/api/oracle/photo-chat/clear', headers=self.headers,
                                       json={'session_id': token})
            self.assertEqual(cleared.status_code, 200)
            response = self.client.post('/api/oracle/photo-chat/followup', headers=self.headers,
                                        json={'session_id': token, 'message': 'What changed?'})
            self.assertEqual(response.status_code, 404)


if __name__ == '__main__':
    unittest.main()
