import { describe } from 'vitest';
import { fuzzSuite } from './fuzz.shared';

describe('fogport/classic fuzz（SDK-INV-01～08）', () => fuzzSuite('fogport/classic@1', 202));
