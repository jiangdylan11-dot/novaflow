import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import { redactModule } from '../../tools/redact-workflow-module.mjs';

test('editor can display H3 duration synchronously after workflow redaction', () => {
  const moduleName = 'ai-sequence-minimax-h3.workflow';
  const source = readFileSync(new URL('../../renderer/' + moduleName + '.js', import.meta.url), 'utf8');
  const browser = redactModule(source, {
    moduleName,
    replacement: name => 'throw new Error("Unexpected server call to ' + name + '")',
  });
  const context = {};
  vm.runInNewContext(browser.code, context);
  for (const fps of [16, 24]) {
    const duration = context.NovaFlowAiSequenceMiniMaxH3Workflow.normalizeDuration({seconds: 5, fps});
    assert.equal(duration.actualDuration.toFixed(2), (duration.frames / fps).toFixed(2));
  }
});
