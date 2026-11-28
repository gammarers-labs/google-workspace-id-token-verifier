import { Hello } from '../src';

describe('Hello', () => {
  test('says hello', () => {
    expect(new Hello().sayHello()).toBe('hello, world!');
  });
});
