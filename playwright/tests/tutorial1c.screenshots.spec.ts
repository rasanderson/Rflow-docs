import { test, expect } from '../fixtures';
import path from 'node:path';
import { mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const imagesDir = path.resolve(rootDir, 'tutorials/figs');

test.use({ deviceScaleFactor: 2 });

test('capture tutorial 1c workflow and nodes', async ({ page }) => {
  // Setup: create the folder that will hold the captured screenshots.
  await mkdir(imagesDir, { recursive: true });

  // Start from the project list and make the page large enough to capture the full panel.
  await page.setViewportSize({ width: 1600, height: 1000 });
  await page.goto('/projects');

  // Find the Tutorial 1C project card, then open it to enter the workflow canvas.
  const card = page
    .locator('article.project-card')
    .filter({ has: page.getByRole('heading', { name: /Tutorial 1c/i }) })
    .first();
  await expect(card).toBeVisible({ timeout: 15_000 });
  await page.waitForLoadState('networkidle', { timeout: 15_000 });
  await card.getByRole('button', { name: /^Open/ }).click();
  const canvas = page.locator('.react-flow');
  await expect(canvas).toBeVisible({ timeout: 15_000 });

  const inputNode = canvas.locator('.react-flow__node').filter({ hasText: /input csv/i }).first();
  await expect(inputNode).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText('Project loaded successfully')).toBeHidden({ timeout: 15_000 });

  // Capture the workflow before executing nodes.
  const workflowNodes = canvas.locator('.react-flow__node');
  const nodeCount = await workflowNodes.count();
  expect(nodeCount, 'The workflow contains no nodes').toBeGreaterThan(0);
  await canvas.locator('.react-flow__controls-fitview').click();
  await canvas.screenshot({
    path: path.join(imagesDir, 'tutorial_1c_workflow.png'),
  });

  // Helper for switching tabs and reaching the panel wrapper that contains the selected node content.
  const tab = (name: string) => page.getByRole('button', { name, exact: true });
  const panel = tab('Input').locator('xpath=../..');

  const runNode = async () => {
    await panel.getByRole('button', { name: 'Run', exact: true }).click();
    const error = panel.getByText(/^Error:/);
    await expect.poll(async () => {
      if (await error.isVisible()) return 'error';
      return (await tab('Output').evaluate((el) => getComputedStyle(el).borderBottomColor)) ===
        'rgb(59, 130, 246)' ? 'output' : 'running';
    }, { timeout: 60_000 }).not.toBe('running');
    if (await error.isVisible()) {
      throw new Error(await error.innerText());
    }
  };

  // Import the tutorial dataset before capturing its output or running downstream nodes.
  const inputCSV = canvas.locator('.react-flow__node').filter({ hasText: /input csv/i }).first();
  await expect(inputCSV).toBeVisible({ timeout: 15_000 });
  await inputCSV.click();
  await panel.locator('input[type="file"]').setInputFiles(
    path.join(rootDir, 'tutorials/data_workflows/bivalves.csv'),
  );
  const dataframeName = panel.getByPlaceholder('e.g., my_df or data.table1');
  if (await dataframeName.inputValue() !== 'bivalves_dat') {
    await dataframeName.fill('bivalves_dat');
  }
  await expect(panel.getByText('Selected: bivalves.csv')).toBeVisible();
  const initialInputSize = await panel.boundingBox();
  if (!initialInputSize) throw new Error('Could not measure the Input CSV panel.');

  await runNode();
  await expect(panel.getByRole('table', { name: 'CSV preview' })).toBeVisible();

  const outputSize = await panel.boundingBox();
  await tab('R code').click();
  await expect(panel.locator('pre')).toBeVisible();
  const rCodeSize = await panel.boundingBox();
  await tab('Input').click();
  await expect(panel.getByText('Selected: bivalves.csv')).toBeVisible();
  const inputSize = await panel.boundingBox();
  if (!outputSize || !rCodeSize || !inputSize) {
    throw new Error('Could not measure the Input CSV panel views.');
  }

  const csvHeight = Math.ceil(Math.max(
    initialInputSize.height, inputSize.height, outputSize.height, rCodeSize.height,
  ));
  const originalStyle = await panel.evaluate((el, height) => {
    const previous = { boxSizing: el.style.boxSizing, minHeight: el.style.minHeight };
    el.style.boxSizing = 'border-box';
    el.style.minHeight = `${height}px`;
    return previous;
  }, csvHeight);

  const csvViews = [
    { tab: 'Input', filename: 'tutorial_1c_inputcsv_input_panel.png' },
    { tab: 'Output', filename: 'tutorial_1c_inputcsv_output_panel.png' },
    { tab: 'R code', filename: 'tutorial_1c_inputcsv_r_panel.png' },
  ];
  let screenshotHeight: number | undefined;
  for (const view of csvViews) {
    await tab(view.tab).click();
    const screenshot = await panel.screenshot({ path: path.join(imagesDir, view.filename) });
    const height = screenshot.readUInt32BE(20);
    if (screenshotHeight === undefined) screenshotHeight = height;
    expect(height).toBe(screenshotHeight);
  }
  await panel.evaluate((el, previous) => {
    el.style.boxSizing = previous.boxSizing;
    el.style.minHeight = previous.minHeight;
  }, originalStyle);

  const capturePanelViews = async (prefix: string, waitForView?: (name: string) => Promise<void>) => {
    const views = [
      { tab: 'Input', filename: `${prefix}_input_panel.png` },
      { tab: 'Output', filename: `${prefix}_output_panel.png` },
      { tab: 'R code', filename: `${prefix}_r_code_panel.png` },
    ];
    const heights: number[] = [];
    for (const view of views) {
      await tab(view.tab).click();
      await waitForView?.(view.tab);
      if (view.tab === 'R code') await expect(panel.locator('pre')).toBeVisible();
      const box = await panel.boundingBox();
      if (!box) throw new Error(`Could not measure the ${view.tab} panel for ${prefix}.`);
      heights.push(box.height);
    }

    const previousStyle = await panel.evaluate((el, height) => {
      const previous = { boxSizing: el.style.boxSizing, minHeight: el.style.minHeight };
      el.style.boxSizing = 'border-box';
      el.style.minHeight = `${height}px`;
      return previous;
    }, Math.ceil(Math.max(...heights)));

    let screenshotHeight: number | undefined;
    for (const view of views) {
      await tab(view.tab).click();
      await waitForView?.(view.tab);
      if (view.tab === 'R code') await expect(panel.locator('pre')).toBeVisible();
      const screenshot = await panel.screenshot({ path: path.join(imagesDir, view.filename) });
      const height = screenshot.readUInt32BE(20);
      if (screenshotHeight === undefined) screenshotHeight = height;
      expect(height).toBe(screenshotHeight);
    }
    await panel.evaluate((el, previous) => {
      el.style.boxSizing = previous.boxSizing;
      el.style.minHeight = previous.minHeight;
    }, previousStyle);
  };

  // Capture the Boxplot node's Input, Output, and R code panels.
  const boxplot = canvas.locator('.react-flow__node').filter({ hasText: /boxplot/i }).first();
  await expect(boxplot).toBeVisible({ timeout: 15_000 });
  await boxplot.click();
  await expect(panel).toBeVisible();
  const boxplotGrouping = panel.getByRole('combobox', { name: 'Grouping variable (X)' });
  const waitForBoxplotInput = async () => {
    await expect(boxplotGrouping.locator('option[value="site"]')).toHaveCount(1);
    await expect(panel.getByText('Loading columns…')).toBeHidden();
  };
  await waitForBoxplotInput();
  await runNode();
  const boxplotImage = panel.getByRole('img', { name: /boxplot/i });
  await expect(boxplotImage).toBeVisible();
  const waitForBoxplotView = async (name: string) => {
    if (name === 'Input') {
      await waitForBoxplotInput();
    } else if (name === 'Output') {
      await expect(boxplotImage).toBeVisible();
      await boxplotImage.evaluate((el) => {
        if (!(el instanceof HTMLImageElement)) throw new Error('Boxplot output is not an image.');
        return el.decode();
      });
    }
  };
  await capturePanelViews('tutorial_1c_boxplot', waitForBoxplotView);

  // Capture the Mean / SD node's Input, Output, and R code panels.
  const meanSD = canvas.locator('.react-flow__node').filter({ hasText: /mean|sd/i }).first();
  await expect(meanSD).toBeVisible({ timeout: 15_000 });
  await meanSD.click();
  await expect(panel).toBeVisible();
  const waitForMeanInput = async () => {
    await expect(panel.locator('.column-chip').getByText('abundance', { exact: true })).toBeVisible();
    await expect(panel.getByText('Loading columns…')).toBeHidden();
  };
  await waitForMeanInput();
  await runNode();
  await expect(panel.getByRole('table', { name: 'Mean and standard deviation statistics table' })).toBeVisible();
  await capturePanelViews('tutorial_1c_mean', async (name) => {
    if (name === 'Input') await waitForMeanInput();
  });

  // Capture the Bar chart node's Input, Output, and R code panels.
  const barchart = canvas.locator('.react-flow__node').filter({ hasText: /bar|chart/i }).first();
  await expect(barchart).toBeVisible({ timeout: 15_000 });
  await barchart.click();
  await expect(panel).toBeVisible();
  const barchartCategory = panel.getByRole('combobox', { name: 'Category variable (X)' });
  const waitForBarchartInput = async () => {
    await expect(barchartCategory.locator('option[value="site"]')).toHaveCount(1);
    await expect(panel.getByText('Loading columns…')).toBeHidden();
  };
  await waitForBarchartInput();
  await runNode();
  const barchartImage = panel.getByRole('img', { name: /bar|chart/i });
  await expect(barchartImage).toBeVisible();
  const waitForBarchartView = async (name: string) => {
    if (name === 'Input') {
      await waitForBarchartInput();
    } else if (name === 'Output') {
      await expect(barchartImage).toBeVisible();
      await barchartImage.evaluate((el) => {
        if (!(el instanceof HTMLImageElement)) throw new Error('Bar chart output is not an image.');
        return el.decode();
      });
    }
  };
  await capturePanelViews('tutorial_1c_barchart', waitForBarchartView);
});
