import {
  latestRelease,
  parseRelease,
  releaseUrl,
} from '../src/services/tripRelease';
const release = {
  build: 12,
  version: '2.0.1',
  applicationId: 'com.rna.vehicle_details_v2',
  bytes: 71000000,
  sha256: 'ac'.repeat(32),
};
it('only exposes data for a strictly newer build and ignores manifest download links', () => {
  expect(
    parseRelease({ ...release, url: 'https://example.invalid/file.apk' }, 11),
  ).toEqual({
    build: 12,
    version: release.version,
    bytes: release.bytes,
    sha256: release.sha256,
  });
  expect(parseRelease(release, 12)).toBeNull();
  expect(parseRelease(release, 13)).toBeNull();
});
it.each([
  { build: 0 },
  { build: '13' },
  { build: 13.5 },
  { build: 2147483648 },
  { bytes: 0 },
  { bytes: 160000000 },
  { sha256: 'ef' },
  { version: '2/3' },
  { applicationId: 'other' },
])('rejects an invalid manifest %o', data => {
  expect(() => parseRelease({ ...release, ...data }, 11)).toThrow();
});
it('coalesces checks, allows manual refresh and recovers after failure', async () => {
  const previous = global.fetch;
  global.fetch = jest
    .fn()
    .mockResolvedValue({ ok: true, json: async () => release });
  try {
    await Promise.all([latestRelease(11), latestRelease(11)]);
    expect(await latestRelease(11)).toMatchObject({ build: 12 });
    expect(global.fetch).toHaveBeenCalledTimes(1);
    expect(global.fetch.mock.calls[0][0].split('?')[0]).toBe(releaseUrl);
    global.fetch.mockResolvedValueOnce({ ok: false });
    await expect(latestRelease(11, true)).rejects.toThrow();
    expect(await latestRelease(11, true)).toMatchObject({ build: 12 });
    expect(global.fetch).toHaveBeenCalledTimes(3);
  } finally {
    global.fetch = previous;
  }
});
