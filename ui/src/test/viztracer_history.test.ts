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

for (const source of ['url', 'stream']) {
  test(`VizTracer iframe preserves Back after loading a ${source} trace`, async ({
    page,
  }) => {
    const trace = {
      traceEvents: [{name: 'event', ph: 'X', ts: 1, dur: 5, pid: 1, tid: 1}],
    };
    await page.route('**/t/ticket', (route) => route.fulfill({json: trace}));
    await page.route('**/before', (route) => route.fulfill({body: 'Before'}));
    await page.route('**/host', (route) =>
      route.fulfill({contentType: 'text/html', body: '<body></body>'}),
    );
    await page.goto('/before');
    await page.goto('/host');
    const length = await page.evaluate(() => history.length);
    await page.evaluate(
      ({source, trace}) => {
        const iframe = document.createElement('iframe');
        iframe.width = '1200';
        iframe.height = '800';
        const hash = source === 'url' ? '#!/?url=/t/ticket' : '#!/viewer';
        iframe.src = '/?testing=1' + hash;
        document.body.appendChild(iframe);
        if (source === 'stream') {
          const viewer = iframe.contentWindow!;
          const timer = setInterval(
            () => viewer.postMessage('PING', location.origin),
            50,
          );
          window.addEventListener('message', (event) => {
            if (event.source !== viewer || event.data !== 'PONG') return;
            clearInterval(timer);
            const blob = new Blob([JSON.stringify(trace)]);
            const stream = blob.stream();
            viewer.postMessage(
              {perfetto: {stream, bytesTotal: blob.size, title: 'Trace'}},
              location.origin,
              [stream],
            );
          });
        }
      },
      {source, trace},
    );

    const viewer = page.frameLocator('iframe');
    await expect(viewer.locator('.pf-timeline-page__timeline')).toBeVisible();
    await expect(viewer.getByTitle('Show sidebar')).toBeVisible();
    await expect
      .poll(() => page.frames()[1].url())
      .toMatch(/#!\/viewer[?].*local_cache_key/);
    expect(await page.evaluate(() => history.length)).toBe(length);
    await page.goBack();
    await expect(page).toHaveURL('/before');
  });
}
