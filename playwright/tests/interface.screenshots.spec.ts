import { test, expect } from '../fixtures';
import path from 'node:path';
import { mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const imagesDir = path.resolve(rootDir, 'tutorials/figs');

test.use({ deviceScaleFactor: 2 });

test('capture interface tutorial images', async ({ page }) => {
  test.setTimeout(180_000);
  await mkdir(imagesDir, { recursive: true });

  await page.setViewportSize({ width: 1600, height: 1000 });
  await page.goto('/projects');
  const projectsRibbon = page.locator('header.projects-header');
  await expect(projectsRibbon).toBeVisible({ timeout: 15_000 });
  await page.waitForLoadState('networkidle', { timeout: 15_000 });

  const projectCard = page.locator('article.project-card')
    .filter({ has: page.getByRole('heading', { name: 'Test project', exact: true }) });
  let currentPage = 1;
  let existingProjectPage: number | undefined;
  while (true) {
    await expect(page.getByRole('button', { name: /new project/i })).toBeEnabled({ timeout: 15_000 });
    await expect(page.getByRole('heading', { name: 'Failed to load projects' })).toHaveCount(0);
    const matches = await projectCard.count();
    if (matches > 1 || (matches === 1 && existingProjectPage !== undefined)) {
      throw new Error('Multiple projects named "Test project" exist; remove the duplicates before running.');
    }
    if (matches === 1) existingProjectPage = currentPage;
    const nextPage = page.getByRole('button', { name: 'Next page' });
    if (await nextPage.count() === 0 || await nextPage.isDisabled()) break;
    await nextPage.click();
    currentPage += 1;
    await expect(page.locator('.pagination-info')).toContainText(`Page ${currentPage} of `);
  }
  const destinationPage = existingProjectPage ?? 1;
  while (currentPage > destinationPage) {
    await page.getByRole('button', { name: 'Previous page' }).click();
    currentPage -= 1;
    await expect(page.locator('.pagination-info')).toContainText(`Page ${currentPage} of `);
    await expect(page.getByRole('button', { name: /new project/i })).toBeEnabled({ timeout: 15_000 });
    await expect(page.getByRole('heading', { name: 'Failed to load projects' })).toHaveCount(0);
  }
  if (existingProjectPage !== undefined) {
    await projectCard.getByRole('button', { name: 'Delete Test project', exact: true }).click();
    const deleteDialog = page.getByRole('dialog');
    await expect(deleteDialog).toContainText('Test project');
    await deleteDialog.getByRole('button', { name: 'Delete Project', exact: true }).click();
    await expect(deleteDialog).toHaveCount(0, { timeout: 15_000 });
    await expect(projectCard).toHaveCount(0, { timeout: 15_000 });
    await page.waitForLoadState('networkidle', { timeout: 15_000 });
  }
  await projectsRibbon.screenshot({ path: path.join(imagesDir, 'interface_rflow_proj_ribbon.png') });

  await page.getByRole('button', { name: /new project/i }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  await page.setViewportSize({ width: 1000, height: 800 });
  await dialog.screenshot({ path: path.join(imagesDir, 'interface_new_project_dialog.png') });
  await dialog.getByLabel(/Project Title/).fill('Test project');
  await dialog.getByRole('button', { name: 'Create Project', exact: true }).click();
  const creationError = dialog.locator('.form-error');
  await expect.poll(async () => {
    if (await creationError.isVisible()) return 'error';
    return await dialog.isVisible() ? 'creating' : 'created';
  }, { timeout: 15_000 }).not.toBe('creating');
  if (await creationError.isVisible()) {
    throw new Error(`Could not create Test project: ${await creationError.innerText()}`);
  }

  await page.setViewportSize({ width: 1600, height: 1000 });
  await expect(projectCard).toBeVisible({ timeout: 15_000 });
  await projectCard.getByRole('button', { name: 'Open Test project', exact: true }).click();

  const canvas = page.locator('.react-flow');
  const pane = canvas.locator('.react-flow__pane');
  await expect(canvas).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText('Project loaded successfully')).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText('Project loaded successfully')).toBeHidden({ timeout: 15_000 });
  await expect(canvas.locator('.react-flow__node')).toHaveCount(0);
  await expect(canvas.locator('.react-flow__edge')).toHaveCount(0);
  await page.screenshot({ path: path.join(imagesDir, 'interface_rflow_workflow_editor.png') });

  const toolbar = page.locator('.panel-left');
  const paneBox = await pane.boundingBox();
  if (!paneBox) throw new Error('Could not measure the workflow canvas.');
  await toolbar.getByRole('button', { name: 'Input CSV', exact: true }).click();
  await expect(page.getByText('Click on Canvas to place Node')).toBeVisible();
  await pane.click({ position: { x: paneBox.width * 0.4, y: paneBox.height * 0.25 } });

  const inputCSV = canvas.locator('.react-flow__node').filter({ hasText: 'Input CSV' });
  await expect(inputCSV).toBeVisible();
  await expect(inputCSV).toContainText('Pending');
  await inputCSV.screenshot({ path: path.join(imagesDir, 'interface_input_csv_pending.png') });
  await inputCSV.click();

  const tab = (name: string) => page.getByRole('button', { name, exact: true });
  const panel = tab('Input').locator('xpath=../..');
  await panel.locator('input[type="file"]').setInputFiles(
    path.join(rootDir, 'tutorials/data_workflows/chick_diet.csv'),
  );
  await panel.getByPlaceholder('e.g., my_df or data.table1').fill('chicks_dat');
  await expect(panel.getByText('Selected: chick_diet.csv')).toBeVisible();
  await panel.screenshot({ path: path.join(imagesDir, 'interface_input_csv_panel_input.png') });

  const runNode = async () => {
    await panel.getByRole('button', { name: 'Run', exact: true }).click();
    const error = panel.getByText(/^Error:/);
    await expect.poll(async () => {
      if (await error.isVisible()) return 'error';
      return (await tab('Output').evaluate((el) => getComputedStyle(el).borderBottomColor)) ===
        'rgb(59, 130, 246)' ? 'output' : 'running';
    }, { timeout: 60_000 }).not.toBe('running');
    if (await error.isVisible()) throw new Error(await error.innerText());
  };

  await runNode();
  await expect(panel.getByRole('table', { name: 'CSV preview' })).toBeVisible();
  await panel.screenshot({ path: path.join(imagesDir, 'interface_input_csv_panel_output.png') });
  await tab('R code').click();
  await expect(panel.locator('pre')).toBeVisible();
  await panel.screenshot({ path: path.join(imagesDir, 'interface_input_csv_panel_rcode.png') });

  await toolbar.getByRole('button', { name: 'Summary stats', exact: true }).click();
  await expect(page.getByText('Click on Canvas to place Node')).toBeVisible();
  const inputBox = await inputCSV.boundingBox();
  const currentPaneBox = await pane.boundingBox();
  if (!inputBox || !currentPaneBox) throw new Error('Could not position the Summary stats node.');
  await pane.click({
    position: {
      x: inputBox.x - currentPaneBox.x + 5,
      y: inputBox.y + inputBox.height - currentPaneBox.y + 150,
    },
  });

  const summary = canvas.locator('.react-flow__node').filter({ hasText: 'Summary stats' });
  await expect(summary).toBeVisible();
  const source = inputCSV.locator('.react-flow__handle.source');
  const target = summary.locator('.react-flow__handle.target');
  const sourceBox = await source.boundingBox();
  const targetBox = await target.boundingBox();
  if (!sourceBox || !targetBox) throw new Error('Could not measure the node connection handles.');
  await page.mouse.move(sourceBox.x + sourceBox.width / 2, sourceBox.y + sourceBox.height / 2);
  await page.mouse.down();
  await page.mouse.move(targetBox.x + targetBox.width / 2, targetBox.y + targetBox.height / 2, { steps: 20 });
  await page.mouse.up();
  await expect(canvas.locator('.react-flow__edge')).toHaveCount(1);
  await expect(summary).toContainText('chicks_dat');
  await canvas.locator('.react-flow__controls-fitview').click();
  await canvas.screenshot({ path: path.join(imagesDir, 'interface_input_csv_summary.png') });

  await summary.click();
  await expect(panel.getByText('Dataset: chicks_dat')).toBeVisible();
  await panel.getByPlaceholder('Describe what this node does (max 80 characters)')
    .fill('Summarise the chick diet data');
  await runNode();
  await expect(panel.getByRole('table', { name: 'Numeric summary statistics table' })).toBeVisible();
  await expect(panel.getByRole('table', { name: 'Non-numeric column summary table' })).toBeVisible();
  const outputBox = await panel.boundingBox();
  if (!outputBox) throw new Error('Could not measure the Summary output panel.');
  const previousStyle = await panel.evaluate((el, height) => {
    const previous = { boxSizing: el.style.boxSizing, minHeight: el.style.minHeight };
    el.style.boxSizing = 'border-box';
    el.style.minHeight = `${height}px`;
    return previous;
  }, Math.ceil(outputBox.height));
  const outputImage = await panel.screenshot({ path: path.join(imagesDir, 'interface_summary_output_panel.png') });
  await tab('R code').click();
  await expect(panel.locator('pre')).toBeVisible();
  const rCodeImage = await panel.screenshot({ path: path.join(imagesDir, 'interface_summary_rcode_panel.png') });
  await tab('Input').click();
  await expect(panel.getByText('Dataset: chicks_dat')).toBeVisible();
  const inputImage = await panel.screenshot({ path: path.join(imagesDir, 'interface_summary_input_panel.png') });
  expect(rCodeImage.readUInt32BE(20)).toBe(outputImage.readUInt32BE(20));
  expect(inputImage.readUInt32BE(20)).toBe(outputImage.readUInt32BE(20));
  await panel.evaluate((el, previous) => {
    el.style.boxSizing = previous.boxSizing;
    el.style.minHeight = previous.minHeight;
  }, previousStyle);

  await toolbar.getByRole('button', { name: /Save Project|Saved/ }).click();
  await expect(page.getByText('Project saved successfully')).toBeVisible({ timeout: 15_000 });
});
