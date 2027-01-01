import {
  uppercaseBusinessRecord,
  uppercaseText,
  uppercaseTripData,
} from '../src/utils/uppercase';

test('business text becomes uppercase while dates, identifiers and search keys remain usable', () => {
  const date = new Date(2026, 10, 3);
  const original = {
    clientId: 'Client-Aa',
    createdBy: 'User-Xy',
    date,
    vehicleNo: 'ka01 aa1234',
    driverName: 'John Doe',
    partyKey: 'party alpha',
    searchTokens: ['warehouse'],
    locations: [
      {
        localId: 'local-xY',
        partyId: 'Party-MixedID',
        from: 'Warehouse\nGate 2',
        to: 'Party Alpha',
      },
    ],
  };
  const result = uppercaseTripData(original);
  expect(result).toMatchObject({
    clientId: 'Client-Aa',
    createdBy: 'User-Xy',
    vehicleNo: 'KA01 AA1234',
    driverName: 'JOHN DOE',
    partyKey: 'party alpha',
    searchTokens: ['warehouse'],
    locations: [
      {
        localId: 'local-xY',
        partyId: 'Party-MixedID',
        from: 'WAREHOUSE\nGATE 2',
        to: 'PARTY ALPHA',
      },
    ],
  });
  expect(result.date).toBe(date);
  expect(original.driverName).toBe('John Doe');
  expect(original.locations[0].from).toBe('Warehouse\nGate 2');
});

test('customer content is uppercase without changing record identity or typed numeric values', () => {
  const result = uppercaseBusinessRecord({
    id: 'Customer-aA',
    msName: 'Alpha Ltd',
    address1: 'Road\nFloor 2',
    gstin: 'ab12cd',
    email: 'Contact@example.com',
    phoneNo: 123,
    msnamelower: 'alpha ltd',
  });
  expect(result).toEqual({
    id: 'Customer-aA',
    msName: 'ALPHA LTD',
    address1: 'ROAD\nFLOOR 2',
    gstin: 'AB12CD',
    email: 'CONTACT@EXAMPLE.COM',
    phoneNo: 123,
    msnamelower: 'alpha ltd',
  });
  expect(uppercaseText(0)).toBe('0');
  expect(uppercaseText(null)).toBe('');
});
