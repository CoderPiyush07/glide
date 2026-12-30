// v0.13.2: restored voiceover still silent + layout fit + scrollbars.
// Root cause: fileUrl percent-encoded the Windows drive colon
// (file:///C%3A/...) so fetch/playback of restored media failed while the
// lane + stored waveform still showed, and captions reported "no voiceover".
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const PM = require('../src/project-media');

test('fileUrlForPath keeps Windows drive colon, encodes spaces/#', () => {
  assert.equal(
    PM.fileUrlForPath('C:\\Users\\Test User\\AppData\\Roaming\\glide\\autosave-media\\voiceover.webm'),
    'file:///C:/Users/Test%20User/AppData/Roaming/glide/autosave-media/voiceover.webm');
  assert.equal(PM.fileUrlForPath('D:\\a#b\\c?d.wav'), 'file:///D:/a%23b/c%3Fd.wav');
  assert.ok(!PM.fileUrlForPath('C:\\x\\voiceover.webm').includes('%3A'));
});

test('fileUrlForPath handles UNC and POSIX paths', () => {
  assert.equal(PM.fileUrlForPath('\\\\server\\share\\a b.wav'), 'file://server/share/a%20b.wav');
  assert.equal(PM.fileUrlForPath('/tmp/a b/voiceover.webm'), 'file:///tmp/a%20b/voiceover.webm');
  assert.equal(PM.fileUrlForPath(''), '');
});

test('layout fit + dark scrollbar CSS present, Reset label short', () => {
  const css = fs.readFileSync(path.join(__dirname, '..', 'src', 'styles.css'), 'utf8');
  const html = fs.readFileSync(path.join(__dirname, '..', 'src', 'index.html'), 'utf8');
  assert.match(css, /#timelineBar \{ flex-wrap: wrap/);
  assert.match(css, /#timelineScroll\.at-fit \{ overflow-x: hidden/);
  assert.match(css, /::-webkit-scrollbar \{ width: 8px; height: 8px; \}/);
  assert.match(css, /\.audio-block\.missing/);
  assert.match(html, /id="resetTimelineBtn" title="Reset timeline/);
  assert.ok(!/>Reset timeline<\/button>/.test(html));
});
