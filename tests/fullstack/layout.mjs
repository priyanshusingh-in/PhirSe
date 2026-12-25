// Layout checks for a stable screen at the four viewports spec 10.2 names: no sideways scroll, tap targets of the size
// DESIGN.md sets, and a visible focus ring after a keyboard Tab. Called between steps, never during a game.
import assert from 'node:assert/strict';

export const VIEWPORTS = [
  [360, 800],
  [390, 844],
  [768, 1024],
  [1440, 900],
];

/** The viewport the smoke run leaves behind, so later steps see the desktop layout they were written for. */
const DESKTOP = { width: 1440, height: 900 };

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
 * Tab through the first controls from the top of the page. Each control that takes focus must show a ring; a press that
 * leaves the document (after the last control) is skipped. Fails when no control takes focus at all.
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
        keyboard: element.matches(':focus-visible'),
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
 * Check the screen that is showing now at all four viewports. Fails with every finding, named by screen and width.
 * `minTarget` is 48 on the player and 44 on the dashboard (DESIGN.md).
 */
export async function checkScreen(page, { name, minTarget }) {
  const findings = [];
  for (const [width, height] of VIEWPORTS) {
    await page.setViewportSize({ width, height });
    for (const problem of [...(await layoutProblems(page, minTarget)), ...(await focusProblems(page))]) {
      findings.push(`${name} at ${width}px: ${problem}`);
    }
  }
  await page.setViewportSize(DESKTOP);
  assert.deepEqual(findings, [], 'layout checks');
}
