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

import {isLocalRequestUrl} from './local_requests';

describe('isLocalRequestUrl', () => {
  const origin = 'http://localhost:8000';

  test('allows same-origin and loopback trace URLs', () => {
    expect(isLocalRequestUrl('/localtrace', origin)).toBe(true);
    expect(isLocalRequestUrl('http://localhost:9001/trace', origin)).toBe(true);
    expect(isLocalRequestUrl('http://127.0.0.1:9001/localtrace', origin)).toBe(
      true,
    );
    expect(isLocalRequestUrl('http://[::1]:9001/trace', origin)).toBe(true);
  });

  test('rejects remote origins and non-HTTP schemes', () => {
    expect(isLocalRequestUrl('https://storage.googleapis.com/a', origin)).toBe(
      false,
    );
    expect(isLocalRequestUrl('https://localhost.example.com/a', origin)).toBe(
      false,
    );
    expect(isLocalRequestUrl('http://localhost@remote.example/a', origin)).toBe(
      false,
    );
    expect(isLocalRequestUrl('file:///localtrace', origin)).toBe(false);
    expect(isLocalRequestUrl('not a url', origin)).toBe(true); // Relative path.
    expect(isLocalRequestUrl('http://[invalid', origin)).toBe(false);
  });
});
