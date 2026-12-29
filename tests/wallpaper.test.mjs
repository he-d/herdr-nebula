import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, writeFile, rm, readdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { promisify } from 'node:util';
import { execFile } from 'node:child_process';

const execute = promisify(execFile);
const PNG = Buffer.from('89504e470d0a1a0a0000000d', 'hex');
const JPEG = Buffer.from('ffd8ffe000104a4649460001', 'hex');
const picture = (magic, text) => Buffer.concat([magic, Buffer.from(text)]);
const shows = async (path, text) => assert.ok((await readFile(path)).toString('latin1').endsWith(text));
const source = await readFile(new URL('../mods/nebula-bar/wallpaper.js', import.meta.url), 'utf8');
const load = () => import(`data:text/javascript;base64,${Buffer.from(source.replace(/import .* from "herdr";/, 'const { exec, appHome, layout, readTextFile, writeTextFile, window } = globalThis.wallpaperTest;')).toString('base64')}#${Math.random()}`);

async function desktopCase(platform, run) {
  const root = await mkdtemp(`${tmpdir()}/herdr-wallpaper-`);
  const app = `${root}/app`;
  const state = { current: { background: { image: 'old' }, children: [] }, follow: false, desktop: null, calls: [] };
  globalThis.wallpaperTest = {
    appHome: () => app, layout: () => state.current,
    window: () => ({ platform }),
    readTextFile: async () => JSON.stringify({ follow_desktop_wallpaper: state.follow, zoom: 1.2 }),
    writeTextFile: async (path, text, expected) => {
      assert.equal(path, `${app}/settings.json`);
      assert.equal(expected, await globalThis.wallpaperTest.readTextFile());
      const prefs = JSON.parse(text);
      assert.equal(prefs.zoom, 1.2);
      state.follow = prefs.follow_desktop_wallpaper;
    },
    exec: async (cmd, args) => {
      state.calls.push([cmd, args]);
      if (cmd === 'herdr-app') {
        state.current = JSON.parse(args[2]).layout;
        return { code: 0, stdout: '' };
      }
      if (cmd === 'gsettings') {
        const key = args.at(-1);
        if (key === 'color-scheme') return { code: 0, stdout: `'${state.dark ? 'prefer-dark' : 'default'}'\n` };
        if (key === 'picture-uri-dark') return { code: 0, stdout: `'${state.darkDesktop ?? ''}'\n` };
        return { code: 0, stdout: `'${state.desktop ?? ''}'\n` };
      }
      if (cmd === 'powershell' && args.at(-1).includes('Get-ItemProperty')) return { code: 0, stdout: `${state.desktop ?? ''}\r\n` };
      if (cmd === 'powershell') return { code: 0, stdout: 'backgrounds/desktop/current-abc.jpg' };
      try { return { code: 0, ...(await execute(cmd, args)) }; }
      catch (error) { return { code: error.code || 1, stdout: '' }; }
    },
  };
  try {
    await mkdir(`${app}/backgrounds/nebula`, { recursive: true });
    await writeFile(`${app}/backgrounds/nebula/1.png`, 'bundled');
    await writeFile(`${app}/backgrounds/nebula/2.png`, 'bundled 2');
    await run(await load(), state, root, app);
  } finally {
    delete globalThis.wallpaperTest;
    await rm(root, { recursive: true, force: true });
  }
}

test('a followed desktop picture is copied by content; same-path edits update it; missing or unsupported pictures fall back', () =>
  desktopCase('linux', async (mod, state, root, app) => {
    state.current = { background: { image: 'old', opacity: 0.8 }, children: [] };
    await mod.matchWallpaper();
    assert.equal(state.current.background.image, 'backgrounds/nebula/1.png');
    state.follow = true;
    const first = `${root}/photo with 'quotes'.png`;
    await writeFile(first, picture(PNG, 'first image'));
    state.desktop = `file://${encodeURI(first)}`;
    await mod.matchWallpaper();
    const image = state.current.background.image;
    assert.match(image, /^backgrounds\/desktop\/.+\.png$/);
    await shows(`${app}/${image}`, 'first image');
    assert.equal(state.current.background.opacity, 0.8);
    const count = state.calls.filter(([cmd]) => cmd === 'herdr-app').length;
    await mod.matchWallpaper();
    assert.equal(state.calls.filter(([cmd]) => cmd === 'herdr-app').length, count);
    await writeFile(first, picture(PNG, 'edited image'));
    await mod.matchWallpaper();
    assert.notEqual(state.current.background.image, image);
    await shows(`${app}/${state.current.background.image}`, 'edited image');
    const second = `${root}/other.jpg`;
    await writeFile(second, picture(JPEG, 'second image'));
    state.desktop = `file://${second}`;
    await mod.matchWallpaper();
    await shows(`${app}/${state.current.background.image}`, 'second image');
    assert.equal((await readdir(`${app}/backgrounds/desktop`)).length, 1);
    state.desktop = `file://${root}/missing.png`;
    await mod.matchWallpaper();
    assert.equal(state.current.background.image, 'backgrounds/nebula/1.png');
    const unsupported = `${root}/image.svg`;
    await writeFile(unsupported, '<svg/>');
    state.desktop = `file://${unsupported}`;
    await mod.matchWallpaper();
    assert.equal(state.current.background.image, 'backgrounds/nebula/1.png');
    state.desktop = `file://${second}`;
    await rm(`${app}/backgrounds/desktop`, { recursive: true });
    await writeFile(`${app}/backgrounds/desktop`, 'not a directory');
    await mod.matchWallpaper();
    assert.equal(state.current.background.image, 'backgrounds/nebula/1.png');
  }));

test('GNOME wallpaper is followed only when asked, dark picture in dark mode', () =>
  desktopCase('linux', async (mod, state, root, app) => {
    const light = `${root}/my background`, dark = `${root}/dark.png`;
    await writeFile(light, picture(JPEG, 'light image'));
    await writeFile(dark, picture(PNG, 'dark image'));
    state.desktop = `file://${encodeURI(light)}`;
    state.darkDesktop = `file://${dark}`;
    await mod.matchWallpaper();
    assert.equal(state.current.background.image, 'backgrounds/nebula/1.png');
    state.follow = true;
    await mod.matchWallpaper();
    await shows(`${app}/${state.current.background.image}`, 'light image');
    state.dark = true;
    await mod.matchWallpaper();
    await shows(`${app}/${state.current.background.image}`, 'dark image');
    state.desktop = 'file:///usr/share/backgrounds/slideshow.xml';
    state.darkDesktop = '';
    await mod.matchWallpaper();
    assert.equal(state.current.background.image, 'backgrounds/nebula/1.png');
    await mod.nextWallpaper();
    assert.equal(state.current.background.image, 'backgrounds/nebula/2.png');
    state.desktop = `file://${encodeURI(light)}`;
    await mod.matchWallpaper();
    state.follow = false;
    await mod.matchWallpaper();
    assert.equal(state.current.background.image, 'backgrounds/nebula/1.png');
  }));

test('Next wallpaper on GNOME stops following the desktop and cycles the layout wallpapers', () =>
  desktopCase('linux', async (mod, state, root) => {
    const image = `${root}/desktop.jpg`;
    await writeFile(image, picture(JPEG, 'desktop image'));
    state.desktop = `file://${image}`;
    state.follow = true;
    await mod.matchWallpaper();
    assert.match(state.current.background.image, /^backgrounds\/desktop\//);

    await mod.nextWallpaper();
    assert.equal(state.current.background.image, 'backgrounds/nebula/1.png');
    assert.equal(state.follow, false);
    await mod.matchWallpaper();
    assert.equal(state.current.background.image, 'backgrounds/nebula/1.png');
    await mod.nextWallpaper();
    assert.equal(state.current.background.image, 'backgrounds/nebula/2.png');
    assert.ok(!state.calls.some(([cmd, args]) => cmd === 'gsettings' && args[0] === 'set'));
  }));

test('Windows wallpaper is read and copied through PowerShell', () =>
  desktopCase('windows', async (mod, state) => {
    state.follow = true;
    state.desktop = "C:\\Users\\José o'neil\\Pictures\\sea.jpg";
    await mod.matchWallpaper();
    assert.equal(state.current.background.image, 'backgrounds/desktop/current-abc.jpg');
    const [, args] = state.calls.find(([cmd, a]) => cmd === 'powershell' && a.at(-1).includes('Copy-Item'));
    assert.ok(args.at(-1).includes("$src = 'C:\\Users\\José o''neil\\Pictures\\sea.jpg'"));
    assert.ok(!state.calls.some(([cmd]) => cmd === 'sh'));
  }));

test('macOS keeps the layout wallpapers even when asked to follow', () =>
  desktopCase('macos', async (mod, state) => {
    state.follow = true;
    await mod.matchWallpaper();
    assert.equal(state.current.background.image, 'backgrounds/nebula/1.png');
  }));

test('turning desktop wallpaper off restores the layout wallpaper inside a wrapped layout', () =>
  desktopCase('linux', async (mod, state) => {
    state.current = { id: 'wrapper', type: 'row', children: [
      { id: 'root', background: { image: 'backgrounds/desktop/current-old.png', fit: 'cover' }, children: [] },
      { id: 'other', children: [] },
    ] };
    await mod.matchWallpaper();
    assert.equal(state.current.children[0].background.image, 'backgrounds/nebula/1.png');
    assert.equal(state.current.children[0].background.fit, 'cover');
    assert.equal(state.current.background, undefined);
    await mod.nextWallpaper();
    assert.equal(state.current.children[0].background.image, 'backgrounds/nebula/2.png');
  }));

test('a retired wallpaper gives way to the first one and goes; added pictures stay and take turns', () =>
  desktopCase('windows', async (mod, state, root, app) => {
    const [retired] = mod.RETIRED;
    assert.equal(retired, 'backgrounds/nebula/2-black-hole.png');
    await writeFile(`${app}/${retired}`, 'old');
    assert.deepEqual(await mod.wallpapers(), ['backgrounds/nebula/1.png', 'backgrounds/nebula/2.png']);
    state.current = { background: { image: retired, fit: 'cover' }, children: [] };
    await mod.matchWallpaper();
    assert.deepEqual(state.current.background, { image: 'backgrounds/nebula/1.png', fit: 'cover' });
    await assert.rejects(readFile(`${app}/${retired}`), /ENOENT/);
    // A picture someone put there is the layout's too; a shown one stays at the next start.
    await writeFile(`${app}/backgrounds/nebula/3-mine.jpg`, 'mine');
    await mod.nextWallpaper();
    await mod.nextWallpaper();
    assert.equal(state.current.background.image, 'backgrounds/nebula/3-mine.jpg');
    const writes = state.calls.filter(([cmd]) => cmd === 'herdr-app').length;
    await mod.matchWallpaper();
    assert.equal(state.calls.filter(([cmd]) => cmd === 'herdr-app').length, writes);
    await mod.nextWallpaper();
    assert.equal(state.current.background.image, 'backgrounds/nebula/1.png');
    // The galaxy alone (as shipped): Next wallpaper leaves the layout alone.
    await rm(`${app}/backgrounds/nebula/2.png`);
    await rm(`${app}/backgrounds/nebula/3-mine.jpg`);
    const before = state.calls.filter(([cmd]) => cmd === 'herdr-app').length;
    await mod.nextWallpaper();
    assert.equal(state.calls.filter(([cmd]) => cmd === 'herdr-app').length, before);
  }));
