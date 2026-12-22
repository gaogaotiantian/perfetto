// Copyright (C) 2020 The Android Open Source Project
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

import type {ErrorDetails} from '../base/logging';
import type {Analytics, TraceCategories} from '../public/analytics';

export interface AnalyticsInternal extends Analytics {
  addDimension(
    arg: {key: string; value: string} | Promise<{key: string; value: string}>,
  ): void;
  initialize(): Promise<void>;
}

// VizTracer is self-hosted and does not send telemetry or error reports.
export function initAnalytics(
  _testingMode: boolean,
  _embeddedMode: boolean,
  _enable: boolean,
  _analyticsId: string | undefined,
): AnalyticsInternal {
  return new NullAnalytics();
}

class NullAnalytics implements AnalyticsInternal {
  addDimension(
    _arg: {key: string; value: string} | Promise<{key: string; value: string}>,
  ) {}
  async initialize() {}
  logEvent(_category: TraceCategories | null, _event: string) {}
  logError(_err: ErrorDetails) {}
  isEnabled(): boolean {
    return false;
  }
}
