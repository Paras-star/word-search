const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const homeSource = fs.readFileSync(path.join(root, 'app/index.tsx'), 'utf8');

test('Home orders Play, Endless Hunt, then Collection with reduced even spacing', () => {
  const play = homeSource.indexOf('testID="play-button"');
  const endless = homeSource.indexOf('testID="endless-home-button"');
  const collection = homeSource.indexOf('testID="collection-button"');

  assert.ok(play >= 0 && play < endless && endless < collection);
  assert.match(homeSource, /actions: \{ gap: 12 \}/);
  assert.match(homeSource, /mainButtons: \{ alignItems: 'center', gap: 12 \}/);
  assert.match(homeSource, /gap: onboardingStep >= 6 \? 8 : 12/);
  assert.match(homeSource, /imageButton: \{ alignSelf: 'center'/);
});

test('Play keeps its dimensions while Endless uses the full new artwork without distortion', () => {
  assert.match(homeSource, /const buttonWidth = Math\.max\(160, Math\.min\(width - 40, 340, \(height \* 0\.09\) \* \(866 \/ 288\)\)\);/);
  assert.match(homeSource, /const buttonHeight = Math\.max\(53, buttonWidth \* \(288 \/ 866\)\);/);
  assert.ok(homeSource.includes(
    `source={require('../assets/images/home/play-button.png')} style={{ width: buttonWidth, height: buttonHeight }} resizeMode="contain"`,
  ));
  assert.ok(homeSource.includes(
    `source={require('../assets/images/home/Endless Hunt.png')} style={{ width: buttonWidth, height: buttonHeight }} resizeMode="contain"`,
  ));
  assert.ok(homeSource.includes(`router.push('/endless')`));
});

test('Collection is slightly smaller and the supplied PNG is preserved at original dimensions', () => {
  assert.match(homeSource, /const collectionButtonWidth = buttonWidth \* 0\.92;/);
  assert.match(homeSource, /const collectionButtonHeight = buttonHeight \* 0\.92;/);
  assert.ok(homeSource.includes(
    `source={require('../assets/images/home/collection-button.png')} style={{ width: collectionButtonWidth, height: collectionButtonHeight }} resizeMode="contain"`,
  ));
  assert.ok(homeSource.includes(`router.push('/collection')`));

  const asset = fs.readFileSync(path.join(root, 'assets/images/home/Endless Hunt.png'));
  assert.equal(asset.toString('ascii', 1, 4), 'PNG');
  assert.equal(asset.readUInt32BE(16), 2129);
  assert.equal(asset.readUInt32BE(20), 738);
});

test('Home offers resume and confirmed abandonment for a saved puzzle', () => {
  assert.match(homeSource, /loadPuzzleSession\(\)/);
  assert.match(homeSource, /testID="resume-puzzle-button"/);
  assert.match(homeSource, /params: \{ resume: '1' \}/);
  assert.match(homeSource, /testID="abandon-saved-puzzle-button"/);
  assert.match(homeSource, /Abandon the saved puzzle\?/);
  assert.match(homeSource, /Keep Puzzle/);
  assert.match(homeSource, /clearPuzzleSession\(\)/);
  assert.match(homeSource, /testID="remove-damaged-puzzle-button"/);
});
