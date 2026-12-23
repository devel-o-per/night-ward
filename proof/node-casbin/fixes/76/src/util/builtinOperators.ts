// Licensed to the Apache Software Foundation (ASF) under one
// or more contributor license agreements.  See the NOTICE file
// distributed with this work for additional information
// regarding copyright ownership.  The ASF licenses this file
// to you under the Apache License, Version 2.0 (the
// "License"); you may not use this file except in compliance
// with the License.  You may obtain a copy of the License at
//
//   https://www.apache.org/licenses/LICENSE-2.0
//
// Unless required by applicable law or agreed to in writing,
// software distributed under the License is distributed on an
// "AS IS" BASIS, WITHOUT WARRANTIES OR CONDITIONS OF ANY
// KIND, either express or implied.  See the License for the
// specific language governing permissions and limitations
// under the License.

import * as rbac from '../rbac';
import { ip } from './ip';
import { minimatch } from 'minimatch';

// regexMatch determines whether key1 matches the pattern of key2 in regular expression.
function regexMatch(key1: string, key2: string): boolean {
  return new RegExp(key2).test(key1);
}

// keyMatch determines whether key1 matches the pattern of key2 (similar to RESTful path),
// key2 can contain a *.
// For example, '/foo/bar' matches '/foo/*'
function keyMatch(key1: string, key2: string): boolean {
  const pos: number = key2.indexOf('*');
  if (pos === -1) {
    return key1 === key2;
  }

  if (key1.length > pos) {
    return key1.slice(0, pos) === key2.slice(0, pos);
  }

  return key1 === key2.slice(0, pos);
}

// keyMatchFunc is the wrapper for keyMatch.
function keyMatchFunc(...args: any[]): boolean {
  const [arg0, arg1] = args;
  const name1: string = (arg0 || '').toString();
  const name2: string = (arg1 || '').toString();

  return keyMatch(name1, name2);
}

// KeyGet returns the matched part
// For example, "/foo/bar/foo" matches "/foo/*"
// "bar/foo" will been returned
function keyGet(key1: string, key2: string): string {
  const pos: number = key2.indexOf('*');
  if (pos === -1) {
    return '';
  }
  if (key1.length > pos) {
    if (key1.slice(0, pos) === key2.slice(0, pos)) {
      return key1.slice(pos, key1.length);
    }
  }
  return '';
}

// keyGetFunc is the wrapper for keyGet.
function keyGetFunc(...args: any[]): string {
  const [arg0, arg1] = args;
  const name1: string = (arg0 || '').toString();
  const name2: string = (arg1 || '').toString();

  return keyGet(name1, name2);
}

// replaceParamSegments performs one pass of
// s.replace(/([^:]*):[^/]+(\/.*)?/g, '$1[^/]+$2') with a single forward scan,
// so the time grows linearly with the length of s.
function replaceParamSegments(s: string): string {
  const len = s.length;
  let out = '';
  let pos = 0;
  for (;;) {
    let k = s.indexOf(':', pos);
    while (k !== -1 && (k + 1 >= len || s[k + 1] === '/')) {
      k = s.indexOf(':', k + 1);
    }
    if (k === -1) {
      break;
    }
    let j = s.indexOf('/', k + 1);
    if (j === -1) {
      j = len;
    }
    let e = j;
    let rest = '';
    if (j < len) {
      e = len;
      for (let i = j + 1; i < len; i++) {
        const c = s[i];
        if (c === '\n' || c === '\r' || c === '\u2028' || c === '\u2029') {
          e = i;
          break;
        }
      }
      rest = s.slice(j, e);
    }
    out += s.slice(pos, k) + '[^/]+' + rest;
    pos = e;
  }
  return out + s.slice(pos);
}

// replaceParamsRepeatedly applies replaceParamSegments until nothing changes or
// no '/:' is left. Used for texts with line breaks.
function replaceParamsRepeatedly(s: string): string {
  for (;;) {
    if (!s.includes('/:')) {
      break;
    }
    const replaced = replaceParamSegments(s);
    if (replaced === s) {
      break;
    }
    s = replaced;
  }
  return s;
}

// replaceParamsOneLine gives the same result as replaceParamsRepeatedly for a text
// without line breaks. There every pass replaces exactly one ':name' segment (the
// first one not yet replaced), so all passes together are done in one forward scan
// instead of rescanning the whole text for each segment.
function replaceParamsOneLine(s: string): string {
  const len = s.length;
  // number of '/:' in the text; the passes go on while there is one
  let pending = 0;
  for (let i = s.indexOf('/:'); i !== -1; i = s.indexOf('/:', i + 1)) {
    pending++;
  }
  let out = '';
  let pos = 0;
  while (pending > 0) {
    let k = s.indexOf(':', pos);
    while (k !== -1 && (k + 1 >= len || s[k + 1] === '/')) {
      k = s.indexOf(':', k + 1);
    }
    if (k === -1) {
      break;
    }
    if (k > 0 && s[k - 1] === '/') {
      pending--;
    }
    let j = s.indexOf('/', k + 1);
    if (j === -1) {
      j = len;
    }
    out += s.slice(pos, k) + '[^/]+';
    pos = j;
  }
  return out + s.slice(pos);
}

// keyMatch2 determines whether key1 matches the pattern of key2 (similar to RESTful path),
// key2 can contain a *.
// For example, '/foo/bar' matches '/foo/*', '/resource1' matches '/:resource'
function keyMatch2(key1: string, key2: string): boolean {
  key2 = key2.replace(/\/\*/g, '/.*');

  key2 = /[\n\r\u2028\u2029]/.test(key2) ? replaceParamsRepeatedly(key2) : replaceParamsOneLine(key2);

  const simple = matchSimpleParams(key1, key2);
  if (simple !== undefined) {
    return simple;
  }

  if (key2 === '*') {
    key2 = '(.*)';
  }
  return regexMatch(key1, '^' + key2 + '$');
}

// matchSimpleParams answers the same as new RegExp('^' + pattern + '$').test(key1) for a
// pattern made only of plain text and '[^/]+' pieces, each piece followed by '/' or the
// end, with one forward scan. Compiling a regular expression with thousands of pieces
// takes more than linear time. It returns undefined for any other pattern.
function matchSimpleParams(key1: string, pattern: string): boolean | undefined {
  if (/[\\^$.|?*+()[\]{}\n\r\u2028\u2029]/.test(pattern.split('[^/]+').join(''))) {
    return undefined;
  }
  const parts = pattern.split('[^/]+');
  const last = parts.length - 1;
  for (let i = 1; i <= last; i++) {
    if (parts[i] === '' ? i !== last : parts[i][0] !== '/') {
      return undefined;
    }
  }
  if (!key1.startsWith(parts[0])) {
    return false;
  }
  let pos = parts[0].length;
  for (let i = 1; i <= last; i++) {
    let end = key1.indexOf('/', pos);
    if (end === -1) {
      end = key1.length;
    }
    if (end === pos || !key1.startsWith(parts[i], end)) {
      return false;
    }
    pos = end + parts[i].length;
  }
  return pos === key1.length;
}

// keyMatch2Func is the wrapper for keyMatch2.
function keyMatch2Func(...args: any[]): boolean {
  const [arg0, arg1] = args;
  const name1: string = (arg0 || '').toString();
  const name2: string = (arg1 || '').toString();

  return keyMatch2(name1, name2);
}

// tokenGroup returns the named capture group that stands in for the i-th pattern
// variable. Values are looked up by group name rather than by position, because the
// pattern can carry capture groups of its own, e.g. "/(a|b)/{id}".
function tokenGroup(i: number, expr: string): string {
  return `(?<casbinToken${i}>${expr})`;
}

// tokenValue returns the value captured for the i-th pattern variable.
function tokenValue(values: RegExpExecArray, i: number): string {
  return (values as RegExpExecArray & { groups: { [key: string]: string } }).groups[`casbinToken${i}`];
}

// KeyGet2 returns value matched pattern
// For example, "/resource1" matches "/:resource"
// if the pathVar == "resource", then "resource1" will be returned
function keyGet2(key1: string, key2: string, pathVar: string): string {
  key2 = key2.replace(/\/\*/g, '/.*');
  if (key2 === '*') {
    key2 = '.*';
  }

  const keys: string[] = [];
  key2 = key2.replace(/:[^/]+/g, (token) => {
    keys.push(token);
    return tokenGroup(keys.length - 1, '[^/]+');
  });

  const values = new RegExp('^' + key2 + '$').exec(key1);
  if (!values) {
    return '';
  }
  const index = keys.indexOf(`:${pathVar}`);
  if (index === -1) {
    return '';
  }
  return tokenValue(values, index);
}

function keyGet2Func(...args: any[]): string {
  const [arg0, arg1, arg2] = args;
  const name1: string = (arg0 || '').toString();
  const name2: string = (arg1 || '').toString();
  const name3: string = (arg2 || '').toString();

  return keyGet2(name1, name2, name3);
}

// keyMatch3 determines whether key1 matches the pattern of key2 (similar to RESTful path), key2 can contain a *.
// For example, '/foo/bar' matches '/foo/*', '/resource1' matches '/{resource}'
function keyMatch3(key1: string, key2: string): boolean {
  key2 = key2.replace(/\/\*/g, '/.*');

  for (;;) {
    if (!key2.includes('/{')) {
      break;
    }
    const replaced = key2.replace(/\{[^/{}]+\}/, '[^/]+');
    if (replaced === key2) {
      break;
    }
    key2 = replaced;
  }

  return regexMatch(key1, '^' + key2 + '$');
}

// keyMatch3Func is the wrapper for keyMatch3.
function keyMatch3Func(...args: any[]): boolean {
  const [arg0, arg1] = args;
  const name1: string = (arg0 || '').toString();
  const name2: string = (arg1 || '').toString();

  return keyMatch3(name1, name2);
}

// replaceBraceTokens replaces each {name} token in key with a capture group in one left-to-right scan.
// A token is '{', then one or more characters that are neither '/' nor '}', then '}'.
function replaceBraceTokens(key: string, tokens: string[]): string {
  const NONE = Infinity;
  let out = '';
  let last = 0;
  let nextClose = -1;
  let nextSlash = -1;
  let i = 0;
  while (i < key.length) {
    if (key[i] !== '{') {
      i++;
      continue;
    }
    if (nextClose < i + 1) {
      const c = key.indexOf('}', i + 1);
      nextClose = c === -1 ? NONE : c;
    }
    if (nextClose === NONE) {
      break;
    }
    if (nextClose === i + 1) {
      i++;
      continue;
    }
    if (nextSlash < i + 1) {
      const s = key.indexOf('/', i + 1);
      nextSlash = s === -1 ? NONE : s;
    }
    if (nextSlash < nextClose) {
      i++;
      continue;
    }
    tokens.push(key.slice(i, nextClose + 1));
    out += key.slice(last, i) + tokenGroup(tokens.length - 1, '[^/]+');
    last = nextClose + 1;
    i = nextClose + 1;
  }
  return out + key.slice(last);
}

// keyMatch4 determines whether key1 matches the pattern of key2 (similar to RESTful path), key2 can contain a *.
// Besides what keyMatch3 does, keyMatch4 can also match repeated patterns:
// "/parent/123/child/123" matches "/parent/{id}/child/{id}"
// "/parent/123/child/456" does not match "/parent/{id}/child/{id}"
// But keyMatch3 will match both.
function keyMatch4(key1: string, key2: string): boolean {
  key2 = key2.replace(/\/\*/g, '/.*');

  const tokens: string[] = [];
  key2 = replaceBraceTokens(key2, tokens);

  const values = new RegExp('^' + key2 + '$').exec(key1);
  if (!values) {
    return false;
  }

  const m = new Map<string, string>();
  for (let i = 0; i < tokens.length; i++) {
    const value = tokenValue(values, i);
    const first = m.get(tokens[i]);
    if (first === undefined) {
      m.set(tokens[i], value);
    } else if (first !== value) {
      return false;
    }
  }

  return true;
}

// keyMatch4Func is the wrapper for keyMatch4.
function keyMatch4Func(...args: any[]): boolean {
  const [arg0, arg1] = args;
  const name1: string = (arg0 || '').toString();
  const name2: string = (arg1 || '').toString();

  return keyMatch4(name1, name2);
}

// KeyMatch determines whether key1 matches the pattern of key2 and ignores the parameters in key2.
// For example, "/foo/bar?status=1&type=2" matches "/foo/bar"
function KeyMatch5(key1: string, key2: string): boolean {
  const i: number = key1.indexOf('?');
  if (i !== -1) {
    key1 = key1.slice(0, i);
  }

  key2 = key2.replace(/\/\*/g, '/.*');

  const regexp = new RegExp(/\{[^/{}]+\}/g);
  for (;;) {
    if (!key2.includes('/{')) {
      break;
    }
    const replaced = key2.replace(regexp, '[^/]+');
    if (replaced === key2) {
      break;
    }
    key2 = replaced;
  }

  return regexMatch(key1, '^' + key2 + '$');
}

// keyMatch5Func is the wrapper for KeyMatch5.
function keyMatch5Func(...args: any[]): boolean {
  const [arg0, arg1] = args;
  const name1: string = (arg0 || '').toString();
  const name2: string = (arg1 || '').toString();

  return KeyMatch5(name1, name2);
}

// regexMatchFunc is the wrapper for regexMatch.
function regexMatchFunc(...args: any[]): boolean {
  const [arg0, arg1] = args;
  const name1: string = (arg0 || '').toString();
  const name2: string = (arg1 || '').toString();

  return regexMatch(name1, name2);
}

// ipMatch determines whether IP address ip1 matches the pattern of IP address ip2,
// ip2 can be an IP address or a CIDR pattern.
// For example, '192.168.2.123' matches '192.168.2.0/24'
function ipMatch(ip1: string, ip2: string): boolean {
  // check ip1
  if (!(ip.isV4Format(ip1) || ip.isV6Format(ip1))) {
    throw new Error('invalid argument: ip1 in ipMatch() function is not an IP address.');
  }
  // check ip2
  const cidrParts: string[] = ip2.split('/');
  if (cidrParts.length === 2) {
    return ip.cidrSubnet(ip2).contains(ip1);
  } else {
    if (!(ip.isV4Format(ip2) || ip.isV6Format(ip2))) {
      throw new Error('invalid argument: ip2 in ipMatch() function is not an IP address.');
    }
    return ip.isEqual(ip1, ip2);
  }
}

// ipMatchFunc is the wrapper for ipMatch.
function ipMatchFunc(...args: any[]): boolean {
  const [arg0, arg1] = args;
  const ip1: string = (arg0 || '').toString();
  const ip2: string = (arg1 || '').toString();

  return ipMatch(ip1, ip2);
}

/**
 * Returns true if the specified `string` matches the given glob `pattern`.
 *
 * @param string String to match
 * @param pattern Glob pattern to use for matching.
 * @returns Returns true if the string matches the glob pattern.
 *
 * @example
 * ```javascript
 * globMatch("abc.conf", "*.conf") => true
 * ```
 */
function globMatch(string: string, pattern: string): boolean {
  // The minimatch doesn't support the pattern starts with *
  // See https://github.com/isaacs/minimatch/issues/195
  if (pattern[0] === '*' && pattern[1] === '/') {
    pattern = pattern.substring(1);
  }
  return minimatch(string, pattern);
}

// generateGFunction is the factory method of the g(_, _) function.
function generateGFunction(rm: rbac.RoleManager): any {
  const memorized = new Map<string, boolean>();
  return async function (...args: any[]): Promise<boolean> {
    const key = args.toString();
    let value = memorized.get(key);
    if (value) {
      return value;
    }

    const [arg0, arg1] = args;
    const name1: string = (arg0 || '').toString();
    const name2: string = (arg1 || '').toString();

    if (!rm) {
      value = name1 === name2;
    } else if (args.length === 2) {
      value = await rm.hasLink(name1, name2);
    } else {
      const domain: string = args[2].toString();
      value = await rm.hasLink(name1, name2, domain);
    }

    memorized.set(key, value);
    return value;
  };
}

// generateSyncedGFunction is the synchronous factory method of the g(_, _) function.
function generateSyncedGFunction(rm: rbac.RoleManager): any {
  const memorized = new Map<string, boolean>();
  return function (...args: any[]): boolean {
    const key = args.toString();
    let value = memorized.get(key);
    if (value) {
      return value;
    }

    const [arg0, arg1] = args;
    const name1: string = (arg0 || '').toString();
    const name2: string = (arg1 || '').toString();

    if (!rm) {
      value = name1 === name2;
    } else if (!rm?.syncedHasLink) {
      throw new Error('RoleManager requires syncedHasLink for synchronous execution');
    } else if (args.length === 2) {
      value = rm.syncedHasLink(name1, name2);
    } else {
      const domain: string = args[2].toString();
      value = rm.syncedHasLink(name1, name2, domain);
    }

    memorized.set(key, value);
    return value;
  };
}

export {
  keyMatchFunc,
  keyGetFunc,
  keyMatch2Func,
  keyGet2Func,
  keyMatch3Func,
  regexMatchFunc,
  ipMatchFunc,
  generateSyncedGFunction,
  generateGFunction,
  keyMatch4Func,
  keyMatch5Func,
  globMatch,
};
