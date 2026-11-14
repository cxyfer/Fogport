import { describe } from 'vitest';
import { fuzzSuite } from './fuzz.shared';

describe('fogport/brisk fuzz（SDK-INV-01～08）', () => fuzzSuite('fogport/brisk@1', 101));
