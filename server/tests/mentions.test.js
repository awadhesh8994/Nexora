import { describe, it, expect } from 'vitest';
import { extractMentions } from '../src/utils/mentions.js';

const users = [{ _id: '1', name: 'Alex Morgan' }, { _id: '2', name: 'Ann' }, { _id: '3', name: 'Annie' }];

describe('extractMentions', () => {
  it('finds full-name mentions', () => {
    expect(extractMentions('hey @Alex Morgan check this', users).ids).toEqual(['1']);
  });
  it('does not confuse names that share a prefix', () => {
    expect(extractMentions('thanks @Annie!', users).ids).toEqual(['3']);
  });
  it('detects @channel', () => {
    expect(extractMentions('@channel standup', users).everyone).toBe(true);
  });
});
