// Copyright (C) 2019 The Android Open Source Project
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

import m from 'mithril';
import type {ErrorDetails} from '../base/logging';
import {VITE_RELOAD_CANCEL_MSG} from '../core/vite_live_reload';
import {getCurrentModalKey, showModal} from '../widgets/modal';
import {AppImpl} from '../core/app_impl';
import {Router} from '../core/router';
import {Intent} from '../widgets/common';
import {Anchor} from '../widgets/anchor';
import {Callout} from '../widgets/callout';
import {CodeSnippet} from '../widgets/code_snippet';
import {Icons} from '../base/semantic_icons';
import {mapStackTraceWithMinifiedSourceMap} from '../base/source_map_utils';

const MODAL_KEY = 'crash_modal';

// Never show more than one dialog per 10s.
const MIN_REPORT_PERIOD_MS = 10000;
let timeLastReport = 0;

export function maybeShowErrorDialog(err: ErrorDetails) {
  const now = performance.now();

  // Sentinel thrown by live_reload.ts to cancel Vite's automatic page reload
  // in favour of our debounced confirm prompt. Not a real error.
  if (err.message.includes(VITE_RELOAD_CANCEL_MSG)) return;

  // Here we rely on the exception message from onCannotGrowMemory function
  if (
    err.message.includes('Cannot enlarge memory') ||
    err.stack.some((entry) => entry.name.includes('base::AlignedAlloc')) ||
    err.stack.some((entry) => entry.name.includes('OutOfMemoryHandler')) ||
    err.stack.some((entry) => entry.name.includes('_emscripten_resize_heap')) ||
    err.stack.some((entry) => entry.name.includes('sbrk')) ||
    /^out of memory$/m.exec(err.message)
  ) {
    showOutOfMemoryDialog();
    // Refresh timeLastReport to prevent a different error showing a dialog
    timeLastReport = now;
    return;
  }

  if (err.message.includes('Unable to claim interface')) {
    showWebUSBError();
    timeLastReport = now;
    return;
  }

  if (err.message.includes('ABT: Got no attachments from extension')) {
    showABTError();
    timeLastReport = now;
    return;
  }

  if (
    err.message.includes('A transfer error has occurred') ||
    err.message.includes('The device was disconnected') ||
    err.message.includes('The transfer was cancelled')
  ) {
    showConnectionLostError();
    timeLastReport = now;
    return;
  }

  if (err.message.includes('(ERR:fmt)')) {
    showUnknownFileError();
    return;
  }

  // A trace_processor parse failure. "(ERR:tp-corrupt)" means it determined the
  // trace is genuinely corrupt/truncated; a bare "(ERR:tp-parse)" is a generic
  // failure to parse. Check the more specific corrupt marker first.
  if (err.message.includes('(ERR:tp-corrupt)')) {
    showTraceParseError('corrupt', err.message);
    return;
  }

  if (err.message.includes('(ERR:tp-parse)')) {
    showTraceParseError('parse', err.message);
    return;
  }

  if (err.message.includes('(ERR:trace_fetch)')) {
    showTraceFetchError(err.message);
    return;
  }

  if (err.message.includes('(ERR:rpc_seq)')) {
    showRpcSequencingError();
    return;
  }

  if (err.message.includes('(ERR:ws)')) {
    showWebsocketConnectionIssue(err.message);
    return;
  }

  // This is only for older version of the UI and for ease of tracking across
  // cherry-picks. Newer versions don't have this exception anymore.
  if (err.message.includes('State hash does not match')) {
    showNewerStateError();
    return;
  }

  if (timeLastReport > 0 && now - timeLastReport <= MIN_REPORT_PERIOD_MS) {
    console.log('Suppressing crash dialog, last error notified too soon.');
    return;
  }
  timeLastReport = now;

  // If we are already showing a crash dialog, don't overwrite it with a newer
  // crash. Usually the first crash matters, the rest avalanching effects.
  if (getCurrentModalKey() === MODAL_KEY) {
    return;
  }

  err.stack = mapStackTraceWithMinifiedSourceMap(err.stack);

  showModal({
    key: MODAL_KEY,
    title: 'Oops, something went wrong. Please file a bug.',
    content: () => m(ErrorDialogComponent, err),
  });
}

class ErrorDialogComponent implements m.ClassComponent<ErrorDetails> {
  view(vnode: m.Vnode<ErrorDetails>) {
    const err = vnode.attrs;
    const stack = err.stack
      .map((entry) => ` - ${entry.name} (${entry.location})`)
      .join('\n');
    return [
      m('.pf-modal-logs', `${err.message}\n${stack}`),
      m(
        'p',
        'Error details remain local. You can choose what to include in a bug report.',
      ),
      m(
        Anchor,
        {
          href: 'https://github.com/google/perfetto/issues/new',
          target: '_blank',
        },
        'File a bug',
      ),
    ];
  }
}

function showOutOfMemoryDialog() {
  const url =
    'https://perfetto.dev/docs/quickstart/trace-analysis#get-trace-processor';

  const tpCmd =
    'curl -LO https://get.perfetto.dev/trace_processor\n' +
    'chmod +x ./trace_processor\n' +
    './trace_processor --httpd /path/to/trace.pftrace\n' +
    '# Reload the UI, it will prompt to use the HTTP+RPC interface';
  showModal({
    title: 'Oops! Your WASM trace processor ran out of memory',
    content: m(
      'div',
      m(
        'span',
        'The in-memory representation of the trace is too big ' +
          'for the browser memory limits.',
      ),
      m('br'),
      m(
        'span',
        'You can work around this problem by using the trace_processor ' +
          'native binary as an accelerator for the UI as follows:',
      ),
      m('br'),
      m('br'),
      m('.pf-modal-bash', tpCmd),
      m('br'),
      m('span', 'For details see '),
      m(Anchor, {href: url, target: '_blank', icon: Icons.ExternalLink}, url),
    ),
  });
}

function showUnknownFileError() {
  showModal({
    title: 'Cannot open this file',
    content: () =>
      m(
        '.pf-error-dialog',
        m(
          Callout,
          {icon: Icons.Info},
          "The file opened doesn't look like a Perfetto trace or any " +
            'other format recognized by the Perfetto trace processor.',
        ),
        m(
          'div',
          m('span.pf-error-dialog__list-label', 'Formats supported'),
          m(
            'ul.pf-error-dialog__list',
            m('li', 'Perfetto protobuf trace'),
            m('li', 'Chrome JSON (chrome://tracing)'),
            m('li', 'Firefox Profiler / Gecko JSON'),
            m('li', 'Android systrace and ftrace text'),
            m('li', 'Android bugreport zip, logcat and dumpstate text'),
            m('li', 'ART method trace and ART hprof heap dump'),
            m('li', 'Linux perf.data and perf script text'),
            m('li', 'Simpleperf proto'),
            m('li', 'macOS Instruments XML export'),
            m('li', 'Fuchsia trace (.fxt)'),
            m('li', 'pprof profile'),
            m('li', 'Collapsed / folded stacks'),
            m('li', 'Ninja build log'),
            m('li', 'Archives of the above (.zip, .tar, .gz)'),
          ),
        ),
        m(
          'p.pf-error-dialog__note',
          'See ',
          m(
            Anchor,
            {
              href: 'https://perfetto.dev/docs/getting-started/other-formats',
              target: '_blank',
              icon: Icons.ExternalLink,
            },
            'the docs',
          ),
          ' for details on each format.',
        ),
      ),
  });
}

type TraceParseErrorVariant = 'corrupt' | 'parse';

function showTraceParseError(variant: TraceParseErrorVariant, message: string) {
  showModal({
    title:
      variant === 'corrupt'
        ? 'Trace file corrupt'
        : 'Unable to parse the trace',
    content: () => m(TraceParseErrorComponent, {variant, message}),
  });
}

// Pull the useful part out of a trace_processor parse error. The raw message
// looks like: "Trace parse failure: <inner> (ERR:tp-corrupt) (ERR:tp-parse)".
// We surface just <inner> without the markers, falling back to the full
// message (with markers stripped) if the pattern doesn't match. The legacy
// "Trace parse failure (<inner>) (ERR:tp-parse)" format is also handled for
// older trace_processor servers.
function extractTraceParseDetails(message: string): string {
  let inner = message.replace(/^Trace parse failure: /, '');
  const legacy = /^Trace parse failure \((.*)\) \(ERR:tp-parse\)/s.exec(inner);
  if (legacy) {
    inner = legacy[1];
  }
  return inner.replace(/\s*\(ERR:tp-(?:corrupt|parse)\)/g, '').trim();
}

// "If you think this is a Perfetto bug, please file a bug <attaching>."
// pointing at go/perfetto-bug for internal users, GitHub issues otherwise.
function fileBugNote(attaching: string): m.Children {
  const bugUrl = AppImpl.instance.isInternalUser
    ? 'http://go/perfetto-bug'
    : 'https://github.com/google/perfetto/issues';
  return m(
    'p.pf-error-dialog__note',
    'If you think this is a Perfetto bug, please ',
    m(
      Anchor,
      {href: bugUrl, target: '_blank', icon: Icons.ExternalLink},
      'file a bug',
    ),
    ` ${attaching}.`,
  );
}

interface TraceParseErrorAttrs {
  readonly variant: TraceParseErrorVariant;
  readonly message: string;
}

class TraceParseErrorComponent implements m.ClassComponent<TraceParseErrorAttrs> {
  view({attrs}: m.Vnode<TraceParseErrorAttrs>): m.Children {
    const {variant, message} = attrs;
    const details = extractTraceParseDetails(message);

    const explanation =
      variant === 'corrupt'
        ? 'The trace file looks damaged or truncated. This is usually caused ' +
          'by an incomplete download or a problem on the device while the ' +
          'trace was being recorded, and is normally not a Perfetto bug.'
        : 'Perfetto could not make sense of this file. It may be malformed, ' +
          'use an unsupported feature, or have hit a trace_processor bug.';

    const whatToDo =
      variant === 'corrupt'
        ? 'Try re-recording the trace, or re-downloading it if it came from ' +
          'somewhere else.'
        : undefined;

    return m(
      '.pf-error-dialog',
      m(
        Callout,
        {
          icon: variant === 'corrupt' ? Icons.Warning : 'error',
          intent: variant === 'corrupt' ? Intent.Warning : Intent.Danger,
        },
        explanation,
      ),
      m(CodeSnippet, {
        text: details,
        language: 'Error details',
        class: 'pf-error-dialog__code',
      }),
      whatToDo !== undefined && m('p.pf-error-dialog__note', whatToDo),
      fileBugNote('attaching the trace'),
    );
  }
}

function showTraceFetchError(message: string) {
  const details = message.replace(/\s*\(ERR:trace_fetch\)/g, '').trim();
  showModal({
    title: 'Could not fetch the trace',
    content: () =>
      m(
        '.pf-error-dialog',
        m(
          Callout,
          {icon: Icons.Warning, intent: Intent.Warning},
          'Perfetto could not download the trace. This usually means the ' +
            'URL is wrong or no longer valid, the server is unreachable, ' +
            'or it does not allow cross-origin requests. It is normally ' +
            'not a Perfetto bug.',
        ),
        m(CodeSnippet, {
          text: details,
          language: 'Error details',
          class: 'pf-error-dialog__code',
        }),
        m(
          'p.pf-error-dialog__note',
          'Check that the trace URL is reachable from your browser and ' +
            'try again.',
        ),
        fileBugNote('including the trace URL'),
      ),
  });
}

function showWebUSBError() {
  showModal({
    title: 'A WebUSB error occurred',
    content: m(
      'div',
      m(
        'span',
        `Cannot access the USB interface for ADB. This can happen when:`,
      ),
      m('br'),
      m('br'),
      m(
        'ul',
        m('li', 'Another tool is already using ADB (e.g., chrome://inspect)'),
        m('li', 'ADB server is running on the host machine'),
        m('li', 'Another profiling tool has exclusive access to the device'),
      ),
      m('br'),
      m('span', 'Try the following solutions:'),
      m('br'),
      m('br'),
      m(
        'ol',
        m('li', 'Close chrome://inspect or other debugging tools'),
        m('li', 'Run the command below to kill the ADB server:'),
      ),
      m('.pf-modal-bash', '> adb kill-server'),
      m('br'),
      m('span', '3. Disconnect and reconnect your device'),
      m('br'),
      m('br'),
      m(
        'span',
        'Note: Perfetto and chrome://inspect cannot be used simultaneously as they both require exclusive access to the USB ADB interface.',
      ),
    ),
  });
}

function showABTError() {
  showModal({
    title: 'An ABT error occurred',
    content: m(
      'div',
      m(
        'span',
        `The Android Bug Tool (ABT) Chrome extension did not pass a valid file.`,
      ),
    ),
  });
}

function showRpcSequencingError() {
  showModal({
    title: 'A TraceProcessor RPC error occurred',
    content: m(
      'div',
      m('p', 'The trace processor RPC sequence ID was broken'),
      m(
        'p',
        `This can happen when using a HTTP trace processor instance and
either accidentally sharing this between multiple tabs or
restarting the trace processor while still in use by UI.`,
      ),
      m(
        'p',
        `Please refresh this tab and ensure that trace processor is used
at most one tab at a time.`,
      ),
    ),
  });
}

function showNewerStateError() {
  showModal({
    title: 'Cannot deserialize the permalink',
    content: m(
      'div',
      m('p', "The state hash doesn't match."),
      m(
        'p',
        'This usually happens when the permalink is generated by a version ' +
          'the UI that is newer than the current version, e.g., when a ' +
          'colleague created the permalink using the Canary or Autopush ' +
          'channel and you are trying to open it using Stable channel.',
      ),
      m(
        'p',
        'Try switching to Canary or Autopush channel from the Flags page ' +
          ' and try again.',
      ),
    ),
    buttons: [
      {
        text: 'Take me to the flags page',
        primary: true,
        action: () => Router.navigate('#!/flags/releaseChannel'),
      },
    ],
  });
}

function showWebsocketConnectionIssue(message: string): void {
  showModal({
    title: 'Unable to connect to the device via websocket',
    content: m(
      'div',
      m('div', 'trace_processor_shell --httpd is unreachable or crashed.'),
      m('pre', message),
    ),
  });
}

function showConnectionLostError(): void {
  showModal({
    title: 'Connection with the ADB device lost',
    content: m(
      'div',
      m('span', `Please connect the device again to restart the recording.`),
      m('br'),
    ),
  });
}
