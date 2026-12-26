// Layout checks for a stable screen at the four viewports spec 10.2 names: no sideways scroll, tap targets of the size
// DESIGN.md sets, and a visible focus ring after a keyboard Tab. Called between steps, never during a game.
// Findings are collected and asserted once at the end, so one run reports every screen. With SCREENSHOTS=true each
// screen is also saved at a phone and a desktop width under test-results/screens.
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';

export const VIEWPORTS = [
  [360, 800],
  [390, 844],
  [768, 1024],
  [1440, 900],
];

/** The viewport the smoke run leaves behind, so later steps see the desktop layout they were written for. */
const DESKTOP = { width: 1440, height: 900 };

const findings = [];
let screens = 0;

/** Save what is showing now, numbered in the order of the walk. Does nothing unless SCREENSHOTS=true. */
export async function screenshot(page, name) {
  if (process.env.SCREENSHOTS !== 'true') return;
  screens += 1;
  const file = `${String(screens).padStart(2, '0')}-${name.replace(/[^a-z0-9]+/gi, '-')}-${page.viewportSize().width}.png`;
  // Let the resized page paint first, or parts of a tall screen can come out blank.
  await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
  await page.screenshot({ path: fileURLToPath(new URL(`./test-results/screens/${file}`, import.meta.url)), fullPage: true });
}

export const layoutFindings = () => findings;
export const assertLayout = () => assert.deepEqual(findings, [], 'layout checks');

async function layoutProblems(page, minTarget) {
  return page.evaluate((minTarget) => {
    const problems = [];
    const root = document.documentElement;
    const describe = (element) => {
      const text = (element.getAttribute('aria-label') || element.textContent || element.name || '').trim().slice(0, 40);
      const classes = typeof element.className === 'string' ? element.className.trim().split(/\s+/).slice(0, 2).join('.') : '';
      return `${element.tagName.toLowerCase()}${classes ? `.${classes}` : ''} "${text}"`;
    };
    if (root.scrollWidth > window.innerWidth) {
      const wide = [...document.querySelectorAll('body *')]
        .filter((element) => element.getBoundingClientRect().right > window.innerWidth + 1)
        .slice(0, 3)
        .map(describe);
      problems.push(`scrolls sideways (${root.scrollWidth}px in ${window.innerWidth}px): ${wide.join(', ')}`);
    }
    const shown = (element) => {
      const style = getComputedStyle(element);
      const box = element.getBoundingClientRect();
      return box.width > 0 && box.height > 0 && style.visibility !== 'hidden' && style.display !== 'none';
    };
    for (const element of document.querySelectorAll('a[href], button, input:not([type=hidden]), select, textarea')) {
      if (!shown(element)) continue;
      // Inline links sit in running text; their line box is not a tap target of its own.
      if (element.tagName === 'A' && getComputedStyle(element).display === 'inline') continue;
      // A checkbox is tapped through its label row (the whole row is the target, DESIGN.md).
      const target = element.matches('input[type=checkbox], input[type=radio]') ? (element.closest('label') ?? element) : element;
      const box = target.getBoundingClientRect();
      if (Math.min(box.width, box.height) < minTarget) {
        problems.push(`tap target ${describe(element)} is ${Math.round(box.width)}x${Math.round(box.height)}, under ${minTarget}px`);
      }
    }
    return problems;
  }, minTarget);
}

/**
 * Tab through five controls, carrying on from where the last walk stopped. Each control that takes focus must
 * show a ring; a press that leaves the document (after the last control) is skipped. Fails when no control takes
 * focus at all.
 */
async function focusProblems(page) {
  const problems = [];
  let reached = 0;
  await page.evaluate(() => document.activeElement?.blur());
  for (let press = 0; press < 5; press += 1) {
    await page.keyboard.press('Tab');
    const focus = await page.evaluate(() => {
      const element = document.activeElement;
      if (!element || element === document.body) return null;
      const style = getComputedStyle(element);
      const ring = (style.outlineStyle !== 'none' && parseFloat(style.outlineWidth) > 0) || style.boxShadow !== 'none';
      return {
        name: `${element.tagName.toLowerCase()} "${(element.getAttribute('aria-label') || element.textContent || '').trim().slice(0, 30)}"`,
        // A date input's calendar button leaves the input without :focus-visible; its ring is still checked.
        keyboard: element.matches(':focus-visible, input[type=date]'),
        ring,
      };
    });
    if (!focus) continue;
    reached += 1;
    if (!focus.keyboard) problems.push(`${focus.name} takes focus without a keyboard focus state`);
    else if (!focus.ring) problems.push(`${focus.name} has no visible focus ring`);
  }
  if (reached === 0) problems.push('Tab reached no control');
  return problems;
}

/**
 * Check the screen that is showing now at all four viewports, noting every finding by screen and width.
 * `minTarget` is 48 on the player and 44 on the dashboard (DESIGN.md).
 */
export async function checkScreen(page, { name, minTarget }) {
  // The heading is up; give the screen's own reads a moment to fill it.
  await page.waitForTimeout(500);
  for (const [width, height] of VIEWPORTS) {
    await page.setViewportSize({ width, height });
    if (width === 390 || width === 1440) await screenshot(page, name);
    for (const problem of [...(await layoutProblems(page, minTarget)), ...(await focusProblems(page))]) {
      findings.push(`${name} at ${width}px: ${problem}`);
    }
  }
  await page.setViewportSize(DESKTOP);
}
