import { createDraftWriter } from '../src/utils/draftWriter';

const deferred = () => {
  let resolve, reject;
  const promise = new Promise((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
};

test('slow storage writes the latest pending snapshot, never stale form versions afterward', async () => {
  const first = deferred();
  const write = jest
    .fn()
    .mockImplementationOnce(() => first.promise)
    .mockResolvedValue(undefined);
  const writer = createDraftWriter(write);
  const complete = writer.enqueue({ text: 'a' });
  await Promise.resolve();
  for (let index = 0; index < 100; index++)
    writer.enqueue({ text: String(index) });
  expect(write).toHaveBeenCalledTimes(1);
  first.resolve();
  await complete;
  await writer.flush();
  expect(write.mock.calls.map(([data]) => data.text)).toEqual(['a', '99']);
});

test('flush waits for pending data before clearing a submitted draft', async () => {
  const storage = deferred();
  const writer = createDraftWriter(() => storage.promise);
  writer.enqueue({ trips: [1, 2], currentTripIndex: 1 });
  let complete = false;
  const flush = writer.flush().then(() => {
    complete = true;
  });
  await Promise.resolve();
  expect(complete).toBe(false);
  storage.resolve();
  await flush;
  expect(complete).toBe(true);
});

test('failed storage reports failure and the next edit can retry', async () => {
  const write = jest
    .fn()
    .mockRejectedValueOnce(new Error('disk full'))
    .mockResolvedValue(undefined);
  const writer = createDraftWriter(write);
  await expect(writer.enqueue('old')).rejects.toThrow('disk full');
  await writer.enqueue('new');
  expect(write).toHaveBeenLastCalledWith('new');
});
