// The browser's own rule that a page needs a click before it makes a sound.
import { expect, test, type Page } from '@playwright/test';
import { open } from './page.ts';

// Recording a trace looks at the page all the time, which the browser takes for a click.
test.use({ trace: 'off' });

const sound = (page: Page) => page.getByRole('switch', { name: 'Sound', exact: true });

test('if a replay starts by itself, says that sound needs a click, and gets it', async ({
  page,
  context,
}) => {
  await open(page, '/workshop?bot=hunter&editor=text');
  await page.getByRole('textbox', { name: 'Seed' }).fill('000004');
  await page.getByRole('button', { name: 'Run match', exact: true }).click();
  await sound(page).click();
  // Another tab, where nobody has clicked. Playwright counts as someone who clicks whenever it looks
  // at a page, so the page itself has to say when the note is there.
  const tab = await context.newPage();
  await tab.addInitScript(() => {
    let isStarted = false;
    const timer = setInterval(() => {
      const play = [...document.querySelectorAll('button')].find(
        ({ textContent }) => textContent === 'Play',
      );
      if (!isStarted && play) {
        isStarted = true;
        play.click();
      }
      if (document.querySelector('main [role=alert]')) {
        clearInterval(timer);
        console.log('The note is there.');
      }
    }, 50);
  });
  const noted = tab.waitForEvent('console', (message) => message.text() === 'The note is there.');
  await tab.goto(page.url());
  await noted;
  const note = tab.getByRole('main').getByRole('alert');
  await expect(note).toHaveText(/^The browser is holding back the sound\./);
  await expect(sound(tab)).toHaveAttribute('aria-checked', 'false');
  await sound(tab).click();
  await expect(sound(tab)).toHaveAttribute('aria-checked', 'true');
  await tab.getByRole('combobox', { name: 'Speed' }).selectOption('4x');
  // It's still on at the end of the match, long after the browser had to start.
  await expect(tab.getByText(/^Turn (\d+) of \1$/)).toBeVisible({ timeout: 60_000 });
  await expect(sound(tab)).toHaveAttribute('aria-checked', 'true');
  await expect(note).toHaveCount(0);
});
