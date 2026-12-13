import { test, expect } from '../fixtures';
import type { Request } from '@playwright/test';
import path from 'node:path';
import { mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const imagesDir = path.resolve(rootDir, 'tutorials/figs');

test.use({ deviceScaleFactor: 2 });

test('capture tutorial 2a workflow and nodes', async ({ page }) => {
  test.setTimeout(300_000);
  await mkdir(imagesDir, { recursive: true });
  await page.setViewportSize({ width: 1600, height: 1000 });
  await page.goto('/projects');

  const card = page.locator('article.project-card')
    .filter({ has: page.getByRole('heading', { name: /Tutorial 2a/i }) })
    .first();
  await expect(card).toBeVisible({ timeout: 15_000 });
  await page.waitForLoadState('networkidle', { timeout: 15_000 });
  await card.getByRole('button', { name: /^Open/ }).click();

  const canvas = page.locator('.react-flow');
  await expect(canvas).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText('Project loaded successfully')).toBeHidden({ timeout: 15_000 });
  await expect(canvas.locator('.react-flow__node')).toHaveCount(8);
  await canvas.locator('.react-flow__controls-fitview').click();
  await canvas.screenshot({ path: path.join(imagesDir, 'tutorial_2a_workflow.png') });

  const tab = (name: string) => page.getByRole('button', { name, exact: true });
  const panel = tab('Input').locator('xpath=../..');
  const selectNode = async (type: string) => {
    const node = canvas.locator(`.react-flow__node-${type}`);
    await expect(node).toHaveCount(1);
    await node.click();
    await expect(panel).toBeVisible();
  };
  const runNode = async () => {
    const failedRequests: string[] = [];
    const onRequestFailed = (request: Request) => {
      const url = new URL(request.url());
      failedRequests.push(`${request.method()} ${url.origin}${url.pathname}: ${request.failure()?.errorText ?? 'unknown failure'}`);
    };
    page.on('requestfailed', onRequestFailed);
    try {
      await panel.getByRole('button', { name: 'Run', exact: true }).click();
      const error = panel.getByText(/^Error:/);
      await expect.poll(async () => {
        if (await error.isVisible()) return 'error';
        return (await tab('Output').evaluate((el) => getComputedStyle(el).borderBottomColor)) ===
          'rgb(59, 130, 246)' ? 'output' : 'running';
      }, { timeout: 60_000 }).not.toBe('running');
      if (await error.isVisible()) {
        const details = failedRequests.length ? failedRequests.join('\n') : 'No failed browser requests observed.';
        throw new Error(`${await error.innerText()}\n${details}`);
      }
    } finally {
      page.off('requestfailed', onRequestFailed);
    }
  };

  type View = 'Input' | 'Output' | 'R code';
  const capturePanelViews = async (
    prefix: string,
    waitForView: (view: View) => Promise<void>,
    options: { rSuffix?: string; suffix?: string; minimumHeight?: number } = {},
  ) => {
    const views: { tab: View; filename: string }[] = [
      { tab: 'Input', filename: `${prefix}_input_panel${options.suffix ?? ''}.png` },
      { tab: 'Output', filename: `${prefix}_output_panel${options.suffix ?? ''}.png` },
      { tab: 'R code', filename: `${prefix}_${options.rSuffix ?? 'r_code_panel'}${options.suffix ?? ''}.png` },
    ];
    const showView = async (view: (typeof views)[number]) => {
      await tab(view.tab).click();
      await waitForView(view.tab);
      if (view.tab === 'R code') await expect(panel.locator('pre')).toBeVisible();
    };
    const setMinHeight = (height: number) => panel.evaluate((el, value) => {
      const previous = { boxSizing: el.style.boxSizing, minHeight: el.style.minHeight };
      el.style.boxSizing = 'border-box';
      el.style.minHeight = `${value}px`;
      return previous;
    }, height);

    let targetHeight = Math.ceil(options.minimumHeight ?? 0);
    const previousStyle = await setMinHeight(targetHeight);
    try {
      // Equalise panel heights on a best-effort basis; small differences are acceptable.
      for (let attempt = 0; attempt < 5; attempt++) {
        let tallest = targetHeight;
        for (const view of views) {
          await showView(view);
          const box = await panel.boundingBox();
          if (!box) throw new Error(`Could not measure the ${view.tab} panel for ${prefix}.`);
          tallest = Math.max(tallest, Math.ceil(box.height));
        }
        if (tallest === targetHeight && attempt > 0) break;
        targetHeight = tallest;
        await setMinHeight(targetHeight);
      }
    } catch (error) {
      await panel.evaluate((el, previous) => {
        el.style.boxSizing = previous.boxSizing;
        el.style.minHeight = previous.minHeight;
      }, previousStyle);
      throw error;
    }

    try {
      for (const view of views) {
        await showView(view);
        await panel.screenshot({ path: path.join(imagesDir, view.filename) });
      }
    } finally {
      await panel.evaluate((el, previous) => {
        el.style.boxSizing = previous.boxSizing;
        el.style.minHeight = previous.minHeight;
      }, previousStyle);
    }
  };

  const waitForImage = async (name: RegExp | string) => {
    const image = panel.getByRole('img', { name });
    await expect(image).toBeVisible();
    await image.evaluate((el) => {
      if (!(el instanceof HTMLImageElement)) throw new Error('Plot output is not an image.');
      return el.decode();
    });
  };
  const waitForModel = async () => {
    await expect(panel.getByText(/^Model:/)).toContainText('caterpillars_dat_lm');
  };

  await selectNode('inputCSV');
  await panel.locator('input[type="file"]').setInputFiles(
    path.join(rootDir, 'tutorials/data_workflows/caterpillars.csv'),
  );
  await panel.getByPlaceholder('e.g., my_df or data.table1').fill('caterpillars_dat');
  await expect(panel.getByText('Selected: caterpillars.csv')).toBeVisible();
  const csvInput = await panel.boundingBox();
  if (!csvInput) throw new Error('Could not measure the Input CSV panel.');
  await runNode();
  await capturePanelViews('tutorial_2a_inputcsv', async (view) => {
    if (view === 'Input') {
      await expect(panel.getByText('Selected: caterpillars.csv')).toBeVisible();
      await expect(panel.getByText('Checking name…')).toBeHidden();
    } else if (view === 'Output') {
      await expect(panel.getByRole('table', { name: 'CSV preview' })).toBeVisible();
      await expect(panel.getByText('Rows: 50 · Columns: 2')).toBeVisible();
    }
  }, { rSuffix: 'r_panel', minimumHeight: csvInput.height });

  await selectNode('summaryStats');
  await expect(panel.getByText('Dataset: caterpillars_dat')).toBeVisible();
  await runNode();
  await capturePanelViews('tutorial_2a_summary_stats', async (view) => {
    if (view === 'Output') {
      await expect(panel.getByRole('table', { name: 'Numeric summary statistics table' })).toBeVisible();
    }
  });

  await selectNode('scatterplot');
  const xColumn = panel.getByRole('combobox', { name: 'X Column' });
  const yColumn = panel.getByRole('combobox', { name: 'Y Column' });
  await expect(xColumn.locator('option[value="tannin"]')).toHaveCount(1);
  await expect(yColumn.locator('option[value="growth"]')).toHaveCount(1);
  await xColumn.selectOption('tannin');
  await yColumn.selectOption('growth');
  await panel.getByRole('combobox', { name: 'Fitted line' }).selectOption('none');
  await panel.getByRole('combobox', { name: 'Colour variable' }).selectOption('');
  await panel.getByRole('checkbox', { name: 'Connect points with line' }).uncheck();
  await panel.getByRole('checkbox', { name: 'Jitter points' }).uncheck();
  await runNode();
  const waitForScatterplot = async (view: View) => {
    if (view === 'Input') {
      await expect(xColumn.locator('option[value="tannin"]')).toHaveCount(1);
      await expect(panel.getByText('Loading columns…')).toBeHidden();
    } else if (view === 'Output') {
      await waitForImage('Scatterplot tannin vs growth');
    }
  };
  await capturePanelViews('tutorial_2a_scatterplot', waitForScatterplot);

  await selectNode('linearModel');
  await expect(panel.getByText('Dataset: caterpillars_dat')).toBeVisible();
  await expect(panel.getByText('tannin', { exact: true })).toBeVisible();
  await expect(panel.getByText('growth', { exact: true })).toBeVisible();
  await expect(panel.getByText('Loading columns…')).toBeHidden();
  await panel.getByRole('radio', { name: 'Summary (Coefficients & R²)' }).check();
  await panel.getByRole('textbox', { name: 'Formula:' }).fill('growth ~ tannin');
  await panel.getByRole('checkbox', { name: /Output linear model to storr/ }).check();
  await panel.getByPlaceholder('caterpillars_dat_lm').fill('caterpillars_dat_lm');
  await runNode();
  await capturePanelViews('tutorial_2a_linear_model', async (view) => {
    if (view === 'Input') {
      await expect(panel.getByText('Loading columns…')).toBeHidden();
      await expect(panel.getByText('Checking name...')).toBeHidden();
    } else if (view === 'Output') {
      await expect(panel.getByRole('table', { name: 'Model coefficients with statistics' })).toBeVisible();
    }
  });

  await selectNode('residuals');
  await waitForModel();
  await runNode();
  await capturePanelViews('tutorial_2a_residuals', async (view) => {
    if (view === 'Output') await expect(panel.getByRole('table', { name: 'Model residuals table' })).toBeVisible();
  });

  await selectNode('histogram');
  const variable = panel.getByRole('combobox', { name: 'Variable', exact: true });
  await expect(variable.locator('option[value="residuals"]')).toHaveCount(1);
  await variable.selectOption('residuals');
  await runNode();
  await capturePanelViews('tutorial_2a_histogram', async (view) => {
    if (view === 'Input') {
      await expect(variable.locator('option[value="residuals"]')).toHaveCount(1);
      await expect(panel.getByText('Loading columns…')).toBeHidden();
    } else if (view === 'Output') {
      await waitForImage('Histogram of residuals');
    }
  });

  await selectNode('diagnostics');
  await waitForModel();
  await panel.getByRole('radio', { name: 'QQ and Residuals plots' }).check();
  await runNode();
  await capturePanelViews('tutorial_2a_diagnostics', async (view) => {
    if (view === 'Output') await waitForImage(/DHARMa diagnostics/);
  });

  await selectNode('predictLM');
  await waitForModel();
  await panel.getByRole('radio', { name: 'Manual values' }).check();
  await panel.getByRole('textbox', { name: 'New data (CSV format):' }).fill('tannin\n3.5');
  await runNode();
  await capturePanelViews('tutorial_2a_predict_lm', async (view) => {
    if (view === 'Output') {
      await expect(panel.getByRole('table', { name: 'Predicted response values table' })).toBeVisible();
    }
  });

  await selectNode('scatterplot');
  await waitForScatterplot('Input');
  await panel.getByRole('combobox', { name: 'Fitted line' }).selectOption('lm');
  await panel.getByRole('checkbox', { name: 'Show confidence interval' }).check();
  await runNode();
  await tab('R code').click();
  await expect(panel.locator('pre')).toContainText('geom_smooth(method = "lm", se = TRUE');
  await capturePanelViews('tutorial_2a_scatterplot', waitForScatterplot, { suffix: '_with_lm' });
});
