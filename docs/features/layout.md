# Page width

Every page on the site is horizontally constrained by
`src/components/Container.astro`, which offers exactly three widths. Nothing
outside that component should set `max-w-*` on a page-level wrapper.

| Width     | Tailwind    | Used for                                                    |
| --------- | ----------- | ----------------------------------------------------------- |
| `wide`    | `max-w-5xl` | The nav and footer, plus every index, grid and map page      |
| `reading` | `max-w-3xl` | Prose: blog posts, about, privacy                            |
| `detail`  | `max-w-3xl` | A single record, and every form                              |

## Why these three

This started as a clean-up. The widths had grown one page at a time and ended
up spread across four values with no rule behind them — the nav sat at `4xl`
while the home page and the places map sat at `5xl`, so the map visibly
overhung the navigation directly above it. Detail pages, meanwhile, were the
narrowest thing on the site at `2xl`, despite being the pages carrying photos
and an embedded map.

The shell is `wide` because it should line up with the widest content beneath
it, not with the average. Prose is deliberately narrower: a paragraph stretched
to 1024px runs well past a comfortable line length, so the shorter measure is a
readability decision rather than an inconsistency, and it should survive any
future tidying.

`reading` and `detail` currently resolve to the same value. They are kept
separate because they're narrow for unrelated reasons — one is about line
length, the other about focus — and there's no reason to assume they'll always
want to move together.

## Using it

```astro
<Container as="section" class="py-16"> ... </Container>
<Container as="article" width="reading" class="py-12"> ... </Container>
<Container width="detail" class="py-12"> ... </Container>
```

`as` picks the element (default `div`), and `class` is merged in for anything
else the caller needs. Vertical padding stays with the caller: it varies far
more than width does and isn't worth standardising.
