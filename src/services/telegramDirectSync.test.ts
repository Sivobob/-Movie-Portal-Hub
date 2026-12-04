import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ACTIVE_TELEGRAM_CHANNEL_ID,
  isLegacyTelegramChannelId,
} from './telegramDirectSync';
import {
  isFirestoreWriteAllowed,
  isQuotaErrorLike,
  markFirestoreQuotaExhausted,
} from './firestoreQuotaService';

test('isLegacyTelegramChannelId rejects deprecated channels and allows active channel', () => {
  assert.equal(ACTIVE_TELEGRAM_CHANNEL_ID, '2880915492');
  assert.equal(isLegacyTelegramChannelId('4451036277'), true);
  assert.equal(isLegacyTelegramChannelId('-1004451036277'), true);
  assert.equal(isLegacyTelegramChannelId('4498557265'), true);
  assert.equal(isLegacyTelegramChannelId('3432917101'), true);
  assert.equal(isLegacyTelegramChannelId('4340768605'), true);
  assert.equal(isLegacyTelegramChannelId('2880915492'), false);
  assert.equal(isLegacyTelegramChannelId('-1002880915492'), false);
  assert.equal(isLegacyTelegramChannelId(''), false);
});

test('firestoreQuotaService allows writes by default until resource-exhausted triggers', () => {
  assert.equal(isQuotaErrorLike({ code: 'resource-exhausted' }), true);
  assert.equal(isQuotaErrorLike({ code: 'permission-denied' }), false);
  assert.equal(isFirestoreWriteAllowed(), true);

  markFirestoreQuotaExhausted(
    { code: 'resource-exhausted' },
    { skipServerNotify: true, explicitUntilMs: Date.now() + 60_000 }
  );
  assert.equal(isFirestoreWriteAllowed(), false);
});
