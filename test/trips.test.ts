import { describe, expect, it } from 'vitest';
import { env } from 'cloudflare:workers';
import {
  addMember,
  addPackingItems,
  canEdit,
  canManage,
  canView,
  create,
  getById,
  getBySlug,
  importableLists,
  listOwned,
  listShared,
  normaliseInput,
  remove,
  removeMember,
  removePackingItem,
  roleFor,
  roleOf,
  setPacked,
  TripsValidationError,
  update,
} from '../src/lib/db/trips';
import { create as createPlace } from '../src/lib/db/places';
import { create as createList } from '../src/lib/db/packing-lists';
import {
  addDays,
  datesBetween,
  daysBetween,
  eventLastDay,
  formatDateRange,
  isIsoDate,
  MAX_EVENT_NIGHTS,
  nightsLabel,
} from '../src/lib/trips-constants';
import { signedInUser, texts } from './helpers';

const LAKE = 'loc_lake';
const HIKE = 'act_hike';

function aTrip(overrides: Record<string, unknown> = {}) {
  return {
    title: 'Pyrenees, June',
    ...overrides,
  } as Parameters<typeof create>[1];
}

async function countRows(table: string, column: string, value: string) {
  const row = await env.DB.prepare(
    `SELECT count(*) AS n FROM ${table} WHERE ${column} = ?`,
  )
    .bind(value)
    .first<{ n: number }>();

  return row?.n ?? 0;
}

describe('trips: dates', () => {
  it('accepts real days and refuses ones that only look like dates', () => {
    expect(isIsoDate('2025-06-12')).toBe(true);
    expect(isIsoDate('2025-02-29')).toBe(false);
    expect(isIsoDate('2024-02-29')).toBe(true);
    expect(isIsoDate('2025-6-1')).toBe(false);
    expect(isIsoDate('yesterday')).toBe(false);
  });

  it('counts and walks days without letting a time zone round them', () => {
    expect(daysBetween('2025-06-12', '2025-06-15')).toBe(3);
    expect(daysBetween('2025-06-15', '2025-06-12')).toBe(-3);
    expect(addDays('2025-02-28', 1)).toBe('2025-03-01');
    expect(datesBetween('2025-06-12', '2025-06-14')).toEqual([
      '2025-06-12',
      '2025-06-13',
      '2025-06-14',
    ]);
    // Across a British clock change, where a local-time walk would drift.
    expect(datesBetween('2025-03-29', '2025-03-31')).toHaveLength(3);
  });

  it('describes a stay by its nights and a day by nothing', () => {
    expect(nightsLabel({ startDate: '2025-06-12', endDate: '2025-06-15' })).toBe(
      '3 nights',
    );
    expect(nightsLabel({ startDate: '2025-06-12', endDate: '2025-06-13' })).toBe(
      '1 night',
    );
    expect(nightsLabel({ startDate: '2025-06-12', endDate: null })).toBeNull();
    expect(eventLastDay({ startDate: '2025-06-12', endDate: '2025-06-15' })).toBe(
      '2025-06-15',
    );
    expect(eventLastDay({ startDate: '2025-06-12', endDate: null })).toBe(
      '2025-06-12',
    );
  });

  it('collapses whatever the two ends of a range share', () => {
    expect(formatDateRange('2025-06-12', '2025-06-15')).toBe('12 – 15 June 2025');
    expect(formatDateRange('2025-06-28', '2025-07-02')).toBe('28 June – 2 July 2025');
    expect(formatDateRange('2025-12-30', '2026-01-02')).toBe(
      '30 December 2025 – 2 January 2026',
    );
    expect(formatDateRange('2025-06-12', '2025-06-12')).toBe('12 June 2025');
    expect(formatDateRange(null, null)).toBeNull();
  });
});

describe('trips: validation', () => {
  it('refuses a trip with no title', () => {
    expect(() => normaliseInput(aTrip({ title: '  ' }))).toThrow(
      TripsValidationError,
    );
  });

  it('refuses a trip that ends before it starts', () => {
    expect(() =>
      normaliseInput(aTrip({ startDate: '2025-06-15', endDate: '2025-06-12' })),
    ).toThrow(/cannot end before it starts/);
  });

  it('refuses a timeline entry that names nothing at all', () => {
    expect(() =>
      normaliseInput(
        aTrip({ events: [{ kind: 'note', startDate: '2025-06-12' }] }),
      ),
    ).toThrow(/needs a place or a title/);
  });

  it('refuses a stay longer than anyone stays', () => {
    expect(() =>
      normaliseInput(
        aTrip({
          events: [
            {
              kind: 'stay',
              title: 'Camp',
              startDate: '2025-06-12',
              endDate: addDays('2025-06-12', MAX_EVENT_NIGHTS + 1),
            },
          ],
        }),
      ),
    ).toThrow(/nights/);
  });

  it('treats an end date on the start day as a single day', () => {
    const [event] = normaliseInput(
      aTrip({
        events: [
          {
            kind: 'activity',
            title: 'Via ferrata',
            startDate: '2025-06-12',
            endDate: '2025-06-12',
          },
        ],
      }),
    ).events;

    expect(event.endDate).toBeNull();
  });
});

describe('trips: creating', () => {
  it('stores the trip, its timeline and its packing list', async () => {
    const owner = await signedInUser();
    const waterfall = await createPlace(owner, {
      name: 'Salt del Sallent',
      location: { typeId: LAKE },
    });

    const { id, slug } = await create(owner, {
      title: 'Pyrenees, June',
      description: 'Three nights at the campsite.',
      startDate: '2025-06-12',
      endDate: '2025-06-15',
      events: [
        {
          kind: 'stay',
          title: 'Camping Vall de Núria',
          startDate: '2025-06-12',
          endDate: '2025-06-15',
        },
        {
          kind: 'activity',
          entryId: waterfall.id,
          startDate: '2025-06-12',
          note: 'Swim underneath it.',
        },
      ],
      packing: { items: ['Tent', 'Stove'] },
    });

    expect(slug).toBe('pyrenees-june');

    const trip = await getById(id, owner);
    expect(trip).not.toBeNull();
    expect(trip!.title).toBe('Pyrenees, June');
    expect(trip!.role).toBe('owner');
    expect(trip!.canEdit).toBe(true);
    expect(trip!.events).toHaveLength(2);
    expect(trip!.packing.map((item) => item.text)).toEqual(['Tent', 'Stove']);
    expect(trip!.packing.every((item) => !item.packed)).toBe(true);
    expect(trip!.itemCount).toBe(2);
    expect(trip!.packedCount).toBe(0);
  });

  it('names an event after the place it points at, and lets a title win', async () => {
    const owner = await signedInUser();
    const place = await createPlace(owner, {
      name: 'Salt del Sallent',
      location: { typeId: LAKE },
    });

    const { id } = await create(owner, {
      title: 'Day out',
      events: [
        { kind: 'activity', entryId: place.id, startDate: '2025-06-12' },
        {
          kind: 'activity',
          entryId: place.id,
          title: 'Second look',
          startDate: '2025-06-13',
        },
      ],
    });

    const trip = await getById(id, owner);
    expect(trip!.events[0].title).toBe('Salt del Sallent');
    expect(trip!.events[0].entry?.slug).toBe(place.slug);
    expect(trip!.events[1].title).toBe('Second look');
    expect(trip!.events[1].entry?.name).toBe('Salt del Sallent');
  });

  it('orders the timeline by day, then by the order it was given', async () => {
    const owner = await signedInUser();

    const { id } = await create(owner, {
      title: 'Two days',
      events: [
        { kind: 'activity', title: 'Via ferrata', startDate: '2025-06-13' },
        { kind: 'activity', title: 'Waterfall', startDate: '2025-06-12' },
        { kind: 'note', title: 'Dinner', startDate: '2025-06-12' },
      ],
    });

    const trip = await getById(id, owner);
    expect(trip!.events.map((event) => event.title)).toEqual([
      'Waterfall',
      'Dinner',
      'Via ferrata',
    ]);
  });

  it('lets two things happen on the same day', async () => {
    const owner = await signedInUser();

    const { id } = await create(owner, {
      title: 'Busy day',
      events: [
        {
          kind: 'stay',
          title: 'Campsite',
          startDate: '2025-06-12',
          endDate: '2025-06-15',
        },
        { kind: 'activity', title: 'Waterfall', startDate: '2025-06-12' },
        { kind: 'activity', title: 'Via ferrata', startDate: '2025-06-13' },
      ],
    });

    const trip = await getById(id, owner);
    const stay = trip!.events.find((event) => event.kind === 'stay')!;

    expect(nightsLabel(stay)).toBe('3 nights');
    expect(
      trip!.events.filter((event) => event.startDate === '2025-06-12'),
    ).toHaveLength(2);
  });

  it('gives two trips of the same name different slugs', async () => {
    const owner = await signedInUser();

    const first = await create(owner, aTrip());
    const second = await create(owner, aTrip());

    expect(second.slug).toBe(`${first.slug}-2`);
    expect(await getBySlug(second.slug, owner)).not.toBeNull();
  });

  it('splits a long timeline across statements rather than one oversized insert', async () => {
    const owner = await signedInUser();
    // An event row binds nine variables against D1's cap of a hundred, so a
    // timeline past eleven days must be spread over several statements.
    const events = Array.from({ length: 30 }, (_, i) => ({
      kind: 'note' as const,
      title: `Day ${i + 1}`,
      startDate: `2025-06-${String(i + 1).padStart(2, '0')}`,
    }));

    const { id } = await create(owner, { title: 'Long trip', events });

    const trip = await getById(id, owner);
    expect(trip!.events).toHaveLength(30);
  });

  it('refuses an event pointing at somebody else’s private place', async () => {    const owner = await signedInUser();
    const stranger = await signedInUser();
    const secret = await createPlace(stranger, {
      name: 'Secret spot',
      location: { typeId: LAKE },
    });

    await expect(
      create(owner, {
        title: 'Trip',
        events: [{ kind: 'activity', entryId: secret.id, startDate: '2025-06-12' }],
      }),
    ).rejects.toThrow(TripsValidationError);

    expect(await countRows('trip', 'user_id', owner.id)).toBe(0);
  });
});

describe('trips: packing lists', () => {
  it('copies a packing list in rather than referencing it', async () => {
    const owner = await signedInUser();
    const listId = await createList(owner.id, {
      title: 'Alpine day hike',
      isPublic: false,
      items: texts('Boots', 'Map', 'Waterproof'),
    });

    const { id } = await create(owner, {
      title: 'Pyrenees',
      packing: { items: ['Passport'], listIds: [listId] },
    });

    const trip = await getById(id, owner);
    expect(trip!.packing.map((item) => item.text)).toEqual([
      'Passport',
      'Boots',
      'Map',
      'Waterproof',
    ]);
    expect(trip!.packing[1].sourceListTitle).toBe('Alpine day hike');

    // Editing the template afterwards must not rewrite the trip.
    await createList(owner.id, {
      title: 'Alpine day hike',
      isPublic: false,
      items: texts('Nothing'),
    });
    const again = await getById(id, owner);
    expect(again!.packing).toHaveLength(4);
  });

  it('answers a list’s options when importing it', async () => {
    const owner = await signedInUser();
    const listId = await createList(owner.id, {
      title: 'Alpine day hike',
      isPublic: false,
      options: [
        { id: 'cook', label: 'Cooking', defaultOn: false },
        { id: 'wild', label: 'Wild camping', defaultOn: true },
      ],
      items: [
        { text: 'Boots' },
        { text: 'Stove', optionIds: ['cook'] },
        { text: 'Trowel', optionIds: ['wild'] },
        { text: 'Water filter', optionIds: ['cook', 'wild'] },
      ],
    });

    const [list] = await importableLists(owner);
    expect(list.options.map((option) => option.label)).toEqual([
      'Cooking',
      'Wild camping',
    ]);

    const wild = list.options.find((option) => option.label === 'Wild camping')!;

    const { id } = await create(owner, {
      title: 'Pyrenees',
      packing: { lists: [{ id: listId, optionIds: [wild.id] }] },
    });

    // Boots is untagged so it always comes; the water filter is tagged with
    // both, and one of them being on is enough.
    const trip = await getById(id, owner);
    expect(trip!.packing.map((item) => item.text)).toEqual([
      'Boots',
      'Trowel',
      'Water filter',
    ]);
  });

  it('takes only the untagged items when no option is chosen', async () => {
    const owner = await signedInUser();
    const listId = await createList(owner.id, {
      title: 'Alpine day hike',
      isPublic: false,
      options: [{ id: 'cook', label: 'Cooking', defaultOn: true }],
      items: [{ text: 'Boots' }, { text: 'Stove', optionIds: ['cook'] }],
    });

    const { id } = await create(owner, {
      title: 'Pyrenees',
      packing: { lists: [{ id: listId, optionIds: [] }] },
    });

    const trip = await getById(id, owner);
    expect(trip!.packing.map((item) => item.text)).toEqual(['Boots']);
  });

  it('takes everything when the list is named without a choice', async () => {
    const owner = await signedInUser();
    const listId = await createList(owner.id, {
      title: 'Alpine day hike',
      isPublic: false,
      options: [{ id: 'cook', label: 'Cooking', defaultOn: false }],
      items: [{ text: 'Boots' }, { text: 'Stove', optionIds: ['cook'] }],
    });

    // Both spellings mean the same thing: no filtering at all.
    const viaLists = await create(owner, {
      title: 'A',
      packing: { lists: [{ id: listId }] },
    });
    const viaIds = await create(owner, {
      title: 'B',
      packing: { listIds: [listId] },
    });

    for (const { id } of [viaLists, viaIds]) {
      const trip = await getById(id, owner);
      expect(trip!.packing.map((item) => item.text)).toEqual(['Boots', 'Stove']);
    }
  });

  it('answers options when pulling a list onto a trip that already exists', async () => {
    const owner = await signedInUser();
    const listId = await createList(owner.id, {
      title: 'Alpine day hike',
      isPublic: false,
      options: [{ id: 'cook', label: 'Cooking', defaultOn: false }],
      items: [{ text: 'Boots' }, { text: 'Stove', optionIds: ['cook'] }],
    });

    const { id } = await create(owner, { title: 'Pyrenees' });
    const [list] = await importableLists(owner);

    const packing = await addPackingItems(id, owner, {
      lists: [{ id: listId, optionIds: [list.options[0].id] }],
    });

    expect(packing!.map((item) => item.text)).toEqual(['Boots', 'Stove']);
  });

  it('refuses a list the viewer cannot see', async () => {
    const owner = await signedInUser();
    const stranger = await signedInUser();
    const secretId = await createList(stranger.id, {
      title: 'Private',
      isPublic: false,
      items: texts('Boots'),
    });

    await expect(
      create(owner, { title: 'Trip', packing: { listIds: [secretId] } }),
    ).rejects.toThrow(/not available/);
  });

  it('appends later items after the ones already there', async () => {
    const owner = await signedInUser();
    const { id } = await create(owner, {
      title: 'Trip',
      packing: { items: ['Tent'] },
    });

    const packing = await addPackingItems(id, owner, { items: ['Stove', ''] });

    expect(packing!.map((item) => item.text)).toEqual(['Tent', 'Stove']);
    expect(packing![1].position).toBeGreaterThan(packing![0].position);
  });

  it('ticks an item off and takes one away', async () => {
    const owner = await signedInUser();
    const { id } = await create(owner, {
      title: 'Trip',
      packing: { items: ['Tent', 'Stove'] },
    });

    const [tent, stove] = (await getById(id, owner))!.packing;

    expect(await setPacked(id, tent.id, owner, true)).toBe(true);
    expect(await removePackingItem(id, stove.id, owner)).toBe(true);

    const trip = await getById(id, owner);
    expect(trip!.packing).toHaveLength(1);
    expect(trip!.packing[0].packed).toBe(true);
    expect(trip!.packedCount).toBe(1);
  });

  it('will not tick an item belonging to another trip', async () => {
    const owner = await signedInUser();
    const mine = await create(owner, {
      title: 'Mine',
      packing: { items: ['Tent'] },
    });
    const other = await create(owner, {
      title: 'Other',
      packing: { items: ['Stove'] },
    });

    const [stove] = (await getById(other.id, owner))!.packing;

    expect(await setPacked(mine.id, stove.id, owner, true)).toBe(false);
  });

  it('splits a long import across statements rather than one oversized insert', async () => {
    const owner = await signedInUser();
    // D1 caps a statement at 100 bound variables and a packing row binds six,
    // so anything past sixteen rows must land in a second statement.
    const items = Array.from({ length: 40 }, (_, i) => `Item ${i + 1}`);

    const { id } = await create(owner, { title: 'Long list', packing: { items } });

    const trip = await getById(id, owner);
    expect(trip!.packing.map((item) => item.text)).toEqual(items);
  });

  it('reuses a timeline row the editor sends back, and drops the rest', async () => {
    const owner = await signedInUser();
    const { id } = await create(owner, {
      title: 'Pyrenees',
      events: [
        { kind: 'note', title: 'First', startDate: '2025-06-12' },
        { kind: 'note', title: 'Second', startDate: '2025-06-13' },
      ],
    });

    const before = (await getById(id, owner))!.events;

    await update(id, owner, {
      title: 'Pyrenees',
      events: [
        { id: before[0].id, kind: 'note', title: 'First, edited', startDate: '2025-06-12' },
        { kind: 'note', title: 'Third', startDate: '2025-06-14' },
      ],
    });

    const after = (await getById(id, owner))!.events;
    expect(after.map((event) => event.title)).toEqual(['First, edited', 'Third']);
    // The kept row is the same row, which is what photos hang off.
    expect(after[0].id).toBe(before[0].id);
    expect(after[1].id).not.toBe(before[1].id);
  });

  it('will not let an edit adopt a timeline row from another trip', async () => {
    const owner = await signedInUser();
    const theirs = await create(owner, {
      title: 'Theirs',
      events: [{ kind: 'note', title: 'Not yours', startDate: '2025-06-12' }],
    });
    const mine = await create(owner, { title: 'Mine' });

    const [stolen] = (await getById(theirs.id, owner))!.events;

    await update(mine.id, owner, {
      title: 'Mine',
      events: [{ id: stolen.id, kind: 'note', title: 'Mine now', startDate: '2025-06-12' }],
    });

    // The other trip keeps its row untouched, and this one made its own.
    const other = await getById(theirs.id, owner);
    expect(other!.events).toHaveLength(1);
    expect(other!.events[0].title).toBe('Not yours');

    const updated = await getById(mine.id, owner);
    expect(updated!.events[0].id).not.toBe(stolen.id);
  });

  it('keeps ticks when the trip itself is edited', async () => {    const owner = await signedInUser();
    const { id } = await create(owner, {
      title: 'Trip',
      packing: { items: ['Tent'] },
    });

    const [tent] = (await getById(id, owner))!.packing;
    await setPacked(id, tent.id, owner, true);

    await update(id, owner, {
      title: 'Trip, renamed',
      events: [{ kind: 'note', title: 'Rained', startDate: '2025-06-12' }],
    });

    const trip = await getById(id, owner);
    expect(trip!.title).toBe('Trip, renamed');
    expect(trip!.packing).toHaveLength(1);
    expect(trip!.packing[0].packed).toBe(true);
  });
});

describe('trips: access', () => {
  it('decides a role from ownership and membership alone', () => {
    expect(roleFor({ ownerId: 'a' }, { id: 'a' })).toBe('owner');
    expect(roleFor({ ownerId: 'a', memberRole: 'editor' }, { id: 'b' })).toBe(
      'editor',
    );
    expect(roleFor({ ownerId: 'a', memberRole: 'viewer' }, { id: 'b' })).toBe(
      'viewer',
    );
    expect(roleFor({ ownerId: 'a' }, { id: 'b' })).toBeNull();
    expect(roleFor({ ownerId: 'a' }, null)).toBeNull();
    // An admin is not a member of other people's holidays.
    expect(roleFor({ ownerId: 'a' }, { id: 'b', role: 'admin' })).toBeNull();

    expect(canView('viewer')).toBe(true);
    expect(canEdit('viewer')).toBe(false);
    expect(canEdit('editor')).toBe(true);
    expect(canManage('editor')).toBe(false);
    expect(canManage('owner')).toBe(true);
  });

  it('hides a trip from everybody it was not shared with', async () => {
    const owner = await signedInUser();
    const stranger = await signedInUser();
    const { id, slug } = await create(owner, aTrip());

    expect(await getById(id, stranger)).toBeNull();
    expect(await getBySlug(slug, stranger)).toBeNull();
    expect(await getById(id, null)).toBeNull();
    expect(await listShared(stranger)).toHaveLength(0);
  });

  it('lets an editor write and a viewer only read', async () => {
    const owner = await signedInUser();
    const editor = await signedInUser();
    const viewer = await signedInUser();
    const { id } = await create(owner, aTrip());

    await addMember(id, owner, editor.email, 'editor');
    await addMember(id, owner, viewer.email, 'viewer');

    expect(await roleOf(id, editor)).toBe('editor');
    expect(await roleOf(id, viewer)).toBe('viewer');

    const asEditor = await getById(id, editor);
    expect(asEditor!.canEdit).toBe(true);
    expect(asEditor!.isOwn).toBe(false);

    const asViewer = await getById(id, viewer);
    expect(asViewer!.canEdit).toBe(false);

    expect(await update(id, editor, aTrip({ title: 'Edited' }))).toBe(true);
    expect(await update(id, viewer, aTrip({ title: 'Nope' }))).toBe(false);
    expect(await addPackingItems(id, viewer, { items: ['Nope'] })).toBeNull();
    expect((await getById(id, owner))!.title).toBe('Edited');
  });

  it('keeps deleting and sharing to the owner', async () => {
    const owner = await signedInUser();
    const editor = await signedInUser();
    const stranger = await signedInUser();
    const { id } = await create(owner, aTrip());

    await addMember(id, owner, editor.email, 'editor');

    expect(await remove(id, editor)).toBe(false);
    expect(await addMember(id, editor, stranger.email, 'viewer')).toBeNull();
    expect(await remove(id, owner)).toBe(true);
    expect(await countRows('trip_member', 'trip_id', id)).toBe(0);
  });

  it('separates the trips you own from the ones you were added to', async () => {
    const owner = await signedInUser();
    const friend = await signedInUser();
    const { id } = await create(owner, aTrip({ title: 'Theirs' }));
    await create(friend, aTrip({ title: 'Mine' }));
    await addMember(id, owner, friend.email, 'viewer');

    expect((await listOwned(friend)).map((trip) => trip.title)).toEqual(['Mine']);

    const shared = await listShared(friend);
    expect(shared.map((trip) => trip.title)).toEqual(['Theirs']);
    expect(shared[0].role).toBe('viewer');
    expect(shared[0].canEdit).toBe(false);
  });

  it('sorts trips by when they happen, with the undated ones first', async () => {
    const owner = await signedInUser();
    await create(owner, aTrip({ title: 'Last June', startDate: '2024-06-01' }));
    await create(owner, aTrip({ title: 'Next spring' }));
    await create(owner, aTrip({ title: 'This summer', startDate: '2025-07-01' }));

    expect((await listOwned(owner)).map((trip) => trip.title)).toEqual([
      'Next spring',
      'This summer',
      'Last June',
    ]);
  });
});

describe('trips: sharing', () => {
  it('lists the owner first and says who else is on the trip', async () => {
    const owner = await signedInUser();
    const friend = await signedInUser();
    const { id } = await create(owner, aTrip());

    const members = await addMember(id, owner, friend.email.toUpperCase(), 'editor');

    expect(members!.map((member) => member.role)).toEqual(['owner', 'editor']);
    expect(members![0].userId).toBe(owner.id);
    expect(members![1].email).toBe(friend.email);
    expect((await getById(id, owner))!.memberCount).toBe(1);
  });

  it('promotes rather than failing when somebody is added twice', async () => {
    const owner = await signedInUser();
    const friend = await signedInUser();
    const { id } = await create(owner, aTrip());

    await addMember(id, owner, friend.email, 'viewer');
    const members = await addMember(id, owner, friend.email, 'editor');

    expect(members).toHaveLength(2);
    expect(await roleOf(id, friend)).toBe('editor');
  });

  it('refuses an email nobody signed in with', async () => {
    const owner = await signedInUser();
    const { id } = await create(owner, aTrip());

    await expect(
      addMember(id, owner, 'nobody@example.com', 'viewer'),
    ).rejects.toThrow(/No account/);
  });

  it('lets somebody leave a trip, but not take anybody else off it', async () => {
    const owner = await signedInUser();
    const friend = await signedInUser();
    const other = await signedInUser();
    const { id } = await create(owner, aTrip());

    await addMember(id, owner, friend.email, 'editor');
    await addMember(id, owner, other.email, 'editor');

    expect(await removeMember(id, friend, other.id)).toBeNull();
    expect(await removeMember(id, friend, friend.id)).toEqual([]);
    expect(await roleOf(id, friend)).toBeNull();
    expect(await getById(id, friend)).toBeNull();

    const members = await removeMember(id, owner, other.id);
    expect(members!.map((member) => member.role)).toEqual(['owner']);
  });

  it('will not remove the owner', async () => {
    const owner = await signedInUser();
    const { id } = await create(owner, aTrip());

    await expect(removeMember(id, owner, owner.id)).rejects.toThrow(
      /owner cannot be removed/,
    );
  });
});

describe('trips: editing', () => {
  it('replaces the whole timeline', async () => {
    const owner = await signedInUser();
    const { id } = await create(owner, {
      title: 'Trip',
      events: [
        { kind: 'activity', title: 'Waterfall', startDate: '2025-06-12' },
        { kind: 'activity', title: 'Via ferrata', startDate: '2025-06-13' },
      ],
    });

    await update(id, owner, {
      title: 'Trip',
      events: [{ kind: 'note', title: 'Rained all week', startDate: '2025-06-12' }],
    });

    const trip = await getById(id, owner);
    expect(trip!.events.map((event) => event.title)).toEqual(['Rained all week']);
    expect(await countRows('trip_event', 'trip_id', id)).toBe(1);
  });

  it('keeps the slug when the title changes', async () => {
    const owner = await signedInUser();
    const { id, slug } = await create(owner, aTrip());

    await update(id, owner, aTrip({ title: 'Something else entirely' }));

    expect((await getBySlug(slug, owner))!.title).toBe('Something else entirely');
  });

  it('leaves the timeline alone when the trip is not the viewer’s', async () => {
    const owner = await signedInUser();
    const stranger = await signedInUser();
    const { id } = await create(owner, {
      title: 'Trip',
      events: [{ kind: 'note', title: 'Rained', startDate: '2025-06-12' }],
    });

    expect(await update(id, stranger, aTrip({ events: [] }))).toBe(false);
    expect(await countRows('trip_event', 'trip_id', id)).toBe(1);
  });

  it('keeps an event when the place it pointed at is deleted', async () => {
    const owner = await signedInUser();
    const place = await createPlace(owner, {
      name: 'Salt del Sallent',
      activity: { typeId: HIKE },
    });
    const { id } = await create(owner, {
      title: 'Trip',
      events: [
        {
          kind: 'activity',
          entryId: place.id,
          title: 'The waterfall walk',
          startDate: '2025-06-12',
        },
      ],
    });

    await env.DB.prepare('DELETE FROM entry WHERE id = ?').bind(place.id).run();

    const trip = await getById(id, owner);
    expect(trip!.events).toHaveLength(1);
    expect(trip!.events[0].title).toBe('The waterfall walk');
    expect(trip!.events[0].entry).toBeNull();
  });
});
