import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

function readComponent(relPath: string): string {
  return fs.readFileSync(path.resolve(process.cwd(), relPath), 'utf8');
}

describe('Settings toolbar button & corner lock badge clarity', () => {
  it('keeps the Settings gear visible with a conditional corner Lock badge in NavigationDock', () => {
    const src = readComponent('src/components/dock/NavigationDock.tsx');
    const settingsBlockMatch = src.match(/onOpenSettings\(\);\s*\}[\s\S]*?<\/button>/);
    assert.ok(settingsBlockMatch, 'Expected Settings button block in NavigationDock.tsx');

    const block = settingsBlockMatch[0];
    assert.match(block, /<Settings className="w-4 h-4" \/>/, 'Settings gear icon must always render');
    assert.match(block, /\{isLocked && \(/, 'Corner lock badge should mount only when PIN-locked');
    assert.match(block, /<Lock className="w-2\.5 h-2\.5/, 'Corner lock badge should render Lock icon');
    assert.doesNotMatch(
      block,
      /isLocked\s*\?\s*<Lock\b/,
      'Should not replace the Settings gear with a standalone Lock icon'
    );
  });

  it('keeps the Settings gear visible with a conditional corner Lock badge in MobileCompanion', () => {
    const src = readComponent('src/components/mobile/MobileCompanion.tsx');
    const settingsBlockMatch = src.match(/onClick=\{onOpenSettings\}[\s\S]*?<\/button>/);
    assert.ok(settingsBlockMatch, 'Expected Settings button block in MobileCompanion.tsx');

    const block = settingsBlockMatch[0];
    assert.match(block, /<Settings className="w-4 h-4" \/>/, 'Settings gear icon must always render');
    assert.match(
      block,
      /\{isSettingsPinRequired\(settings\) && \(/,
      'Corner lock badge should mount only when PIN-locked'
    );
    assert.match(block, /<Lock className="w-2 h-2/, 'Corner lock badge should render Lock icon');
    assert.doesNotMatch(
      block,
      /isSettingsPinRequired\(settings\)\s*\?\s*\(\s*<Lock\b/,
      'Should not replace the Settings gear with a standalone Lock icon'
    );
  });

  it('shows a conditional Lock PIN badge on the Settings row in AmbientQuickMenu', () => {
    const src = readComponent('src/components/dock/AmbientQuickMenu.tsx');
    assert.match(
      src,
      /import\s*\{[\s\S]*\bLock\b[\s\S]*\}\s*from\s*['"]lucide-react['"]/,
      'AmbientQuickMenu must import Lock icon'
    );

    const settingsRowMatch = src.match(/Settings & Boards Manager[\s\S]*?<\/button>/);
    assert.ok(settingsRowMatch, 'Expected Settings & Boards Manager row in AmbientQuickMenu.tsx');
    const row = settingsRowMatch[0];
    assert.match(row, /isSettingsPinRequired\(settings\)\s*\?/, 'Should show PIN pill when locked');
    assert.match(row, /<Lock className="w-2\.5 h-2\.5" \/>/, 'PIN pill should display Lock icon');
  });
});
