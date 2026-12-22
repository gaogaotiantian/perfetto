// Copyright (C) 2026 The Android Open Source Project
//
// Licensed under the Apache License, Version 2.0 (the "License");
// you may not use this file except in compliance with the License.
// You may obtain a copy of the License at
//
//      http://www.apache.org/licenses/LICENSE-2.0
//
// Unless required by applicable law or agreed to in writing, software
// distributed under the License is distributed on an "AS IS" BASIS,
// WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
// See the License for the specific language governing permissions and
// limitations under the License.

import {expect, test} from '@playwright/test';
import {PerfettoTestHelper} from './perfetto_ui_test_helper';

test('VizTracer source pane scrolls to the selected span', async ({page}) => {
  const spans = [
    {functionName: 'first_span', file: 'first.py', line: 37},
    {functionName: 'second_span', file: 'first.py', line: 110},
    {functionName: 'other_span', file: 'other.py', line: 55},
  ].map((span) => ({
    ...span,
    name: `${span.functionName} (${span.file}:${span.line})`,
  }));
  const files = new Map<string, string[]>();
  for (const {file, line, functionName} of spans) {
    const lines = files.get(file) ?? Array<string>(180).fill('# Source line');
    lines[line - 1] = `def ${functionName}(): pass`;
    files.set(file, lines);
  }

  const requests: string[] = [];
  page.on('request', (request) =>
    requests.push(new URL(request.url()).pathname),
  );
  await page.route('**/vizviewer_info', (route) => route.fulfill({json: {}}));
  await page.route('**/localtrace', (route) =>
    route.fulfill({
      json: {
        traceEvents: spans.map(({name}, i) => ({
          name,
          ph: 'X',
          ts: 10_000 * i,
          dur: 5_000,
          pid: 1,
          tid: 1,
        })),
        metadata: {
          viztracer_file_info: {
            files: Object.fromEntries(
              Array.from(files, ([file, lines]) => [
                file,
                [lines.join('\n'), lines.length - 1],
              ]),
            ),
            functions: Object.fromEntries(
              spans.map(({name, file, line}) => [name, [file, line]]),
            ),
          },
        },
      },
    }),
  );

  const pth = new PerfettoTestHelper(page);
  await page.goto('/?testing=1');
  await expect(page.locator('.pf-timeline-page__timeline')).toBeVisible();
  await pth.waitForPerfettoIdle();
  await page.evaluate(() => {
    self.app.settings.get<boolean>('inVscode')?.set(true);
    self.addEventListener('message', (event) => {
      if (
        event.data?.type === 'viztracer' &&
        event.data?.action === 'openfile'
      ) {
        document.body.dataset.openFile = JSON.stringify(event.data);
      }
    });
  });

  const pane = page.locator('pre.language-py.line-numbers');
  for (const {name, file, line, functionName} of spans) {
    await page.evaluate(async (name) => {
      const trace = self.app.trace!;
      const result = await trace.engine.query(
        `SELECT id FROM slice WHERE name = '${name}'`,
      );
      const id = Number(result.iter({}).get('id'));
      await trace.selection.selectSqlEvent('slice', id, {
        switchToCurrentSelectionTab: true,
      });
    }, name);
    await pth.waitForPerfettoIdle();
    await expect(pane).toContainText(`def ${functionName}`);
    await page.getByRole('button', {name: 'Open in VSCode'}).click();
    await expect(page.locator('body')).toHaveAttribute(
      'data-open-file',
      JSON.stringify({type: 'viztracer', action: 'openfile', file, line}),
    );
    const firstVisibleLine = await pane.evaluate((pre) => {
      const rows = pre.querySelector('.line-numbers-rows')?.children;
      if (!rows) throw new Error('Missing line numbers');
      const viewportTop = pre.getBoundingClientRect().top + pre.clientTop;
      return (
        Array.from(rows).findIndex(
          (row) => row.getBoundingClientRect().bottom > viewportTop,
        ) + 1
      );
    });
    expect(firstVisibleLine).toBe(line);

    const manualScrollTop = await pane.evaluate((pre) => {
      pre.scrollTop += 100;
      return pre.scrollTop;
    });
    await page.evaluate(() => self.app.raf.scheduleFullRedraw());
    await pth.waitForPerfettoIdle();
    expect(await pane.evaluate((pre) => pre.scrollTop)).toBe(manualScrollTop);
  }
  expect(requests.filter((path) => path === '/localtrace')).toHaveLength(1);
  expect(requests).not.toContain('/file_info');
});
