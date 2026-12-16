import assert from 'node:assert/strict';
import { test } from 'node:test';
import { titleText, folderName } from '../ui/titles.js';

test("a Windows console's program path is no title; a command after it is", () => {
  assert.equal(titleText('C:\\Program Files\\WindowsApps\\Microsoft.PowerShell_7.7.1.0_x64__8wekyb3d8bbwe\\pwsh.exe'), '');
  assert.equal(titleText('C:\\WINDOWS\\system32\\cmd.exe'), '');
  assert.equal(titleText('Administrator: C:\\WINDOWS\\system32\\cmd.exe - nvim notes.md'), 'nvim notes.md');
  assert.equal(titleText('C:/Tools/agy.exe'), '');
  assert.equal(titleText('\\\\server\\share\\run.bat'), '');
  // Titles that say something stay as they are.
  assert.equal(titleText('✳ Fix the login form'), '✳ Fix the login form');
  assert.equal(titleText('nvim C:\\notes\\todo.md'), 'nvim C:\\notes\\todo.md');
  assert.equal(titleText('hed@box: ~/src'), 'hed@box: ~/src');
  assert.equal(titleText('C:\\Users\\HED\\setup.exe.txt'), 'C:\\Users\\HED\\setup.exe.txt');
  assert.equal(titleText(null), '');
});

test('a folder is named by its last part, the home folder ~, on Windows as elsewhere', () => {
  const win = 'C:\\Users\\HED';
  assert.equal(folderName('C:\\Users\\HED\\Documents\\_GITREPOSITORIES\\herdr-nebula', win), 'herdr-nebula');
  assert.equal(folderName('C:\\Users\\HED\\Desktop\\Urlaub\\20226\\12\\', win), '12');
  assert.equal(folderName('C:\\Users\\HED', win), '~');
  assert.equal(folderName('c:\\users\\hed\\', win), '~');
  assert.equal(folderName('C:/Users/HED', win), '~');
  assert.equal(folderName('C:\\', win), 'C:');
  assert.equal(folderName('/home/hed/src/app', '/home/hed'), 'app');
  assert.equal(folderName('/home/hed', '/home/hed'), '~');
  assert.equal(folderName('/Users/hed', '/Users/hed'), '~');
  assert.equal(folderName('/Users/hed', '/Users/other'), 'hed');
  // Another machine's home, seen from here.
  assert.equal(folderName('/home/deploy', win), '~');
  assert.equal(folderName('/root/', win), '~');
  assert.equal(folderName('/', win), '/');
  assert.equal(folderName('', win), '');
  assert.equal(folderName(null, win), '');
});
