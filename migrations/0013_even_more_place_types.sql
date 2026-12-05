-- More types, found by trying to record real places, and two icons.
--
-- **Montserrat is a mountain range.** It is also a natural park, but that is
-- the Ordesa problem from 0005 again: a type has cardinality one, and a park
-- is a designation layered over a landform. It waits for tags.
--
-- **The Cirque de Gavarnie is a cirque.** `Cirque` is precise, and
-- `Mountain landform` catches the rest of the shapes a mountain makes (an
-- arête, a col that is not a pass, a ridge) without falling back to `Other`.
-- It is deliberately narrower than "the big one": it says what a thing is.
--
-- **Food and stopping.** A picnic spot is not a viewpoint or a car park, and a
-- bakery or a bar is not a restaurant.
--
-- Icons, per 0003: 🪜 for a via ferrata is honest — the route is rungs and
-- cable, and it no longer collides with 🧗 for climbing. 💦 for a lake is a
-- splash of water rather than scenery, which is what ruled out 🏞️.

INSERT OR IGNORE INTO entry_type (id, kind, slug, label, icon, colour, position) VALUES
  ('loc_range',      'location', 'mountain-range',    'Mountain range',    '🏔️', '#44403c', 115),
  ('loc_cirque',     'location', 'cirque',            'Cirque',            NULL,  '#6b7280', 125),
  ('loc_landform',   'location', 'mountain-landform', 'Mountain landform', NULL,  '#a8a29e', 135),
  ('loc_picnic',     'location', 'picnic-spot',       'Picnic spot',       '🧺', '#84cc16', 175),
  ('loc_bakery',     'location', 'bakery',            'Bakery',            '🥐', '#d97706', 183),
  ('loc_bar',        'location', 'bar',               'Bar',               '🍺', '#be123c', 186);

UPDATE entry_type SET icon = '🪜' WHERE id = 'act_via_ferrata';
UPDATE entry_type SET icon = '💦' WHERE id = 'loc_lake';
