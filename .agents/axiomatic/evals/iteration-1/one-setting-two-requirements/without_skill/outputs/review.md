# Avatar cache TTL: coupling review

## Verdict

The design is coupled, and no TTL value will end the flip-flop. `AVATAR_CACHE_TTL_SECONDS` is the only control for two requirements that push it in opposite directions: freshness needs it at 60 seconds or less, and origin load needs it at roughly 210 seconds or more. The two ranges do not overlap, so every value breaks one requirement.

The change to make is to give freshness its own mechanism: write the new picture into the cache when it is updated. The TTL then serves origin load alone and can be long.

As the files stand, the 60-second promise from SUP-212 is being missed now. At the current TTL of 300, a changed picture can take up to 5 minutes to show.

Scope: I read the five files, ran the existing tests with the TTL patched in memory, and modelled the proposed change in a scratch script. No file in the repository was changed, and I have no production measurements.

## The current design

Axiomatic design maps each functional requirement (FR) to the design parameter (DP) that satisfies it. Its independence axiom asks that each requirement can be adjusted without disturbing the others. The README gives two requirements and the code gives one parameter.

| Requirement | TTL, the only parameter |
|---|---|
| FR1 Freshness: a changed picture shows everywhere within 60 seconds | Depends on it. Needs TTL of 60 s or less |
| FR2 Origin load: under 40 requests per second to `img-origin-1`, including the Monday peak of about 900 views per second | Depends on it. Needs TTL of about 210 s or more |

Why each requirement depends on the TTL:

- **Freshness.** `update_avatar` writes only to the origin (`service.py` lines 20 to 23). Readers keep getting the cached copy until it expires, so worst-case staleness equals the TTL. Even a TTL of 60 meets the promise with no margin.
- **Origin load.** Every cache miss in `get_avatar` is one origin request (`service.py` lines 14 to 17), and the TTL sets how often misses happen.

Axiomatic design's first theorem says that a design with fewer parameters than requirements is coupled or cannot meet its requirements. The numbers show that this one cannot meet them.

**Where 210 seconds comes from.** INC-88 measured 140 requests per second at the Monday peak with a TTL of 60. Making the TTL k times longer cuts origin traffic by at most a factor of k, because an often-viewed avatar is refetched once per TTL and a rarely viewed one misses whatever the TTL is. Getting from 140 to under 40 needs a factor of at least 3.5, so a TTL of at least 210 seconds. This is a floor from one measurement and it assumes February's traffic mix; the real threshold may be higher. Put another way, at least 95.6% of peak views must come from the cache, and during INC-88 it was 84%.

## The changelog is this matrix played out

| Date | TTL change | Requirement it fixed | Requirement it broke |
|---|---|---|---|
| 15 Jan | 3600 to 60 | Freshness, with no margin | Origin load: INC-88, 140 requests per second |
| 10 Feb | 60 to 900 | Origin load | Freshness: stale for up to 15 minutes |
| 21 Apr | 900 to 30 | Freshness | Origin load: CPU alarms two days running, midweek, before the value met a Monday peak |
| 23 Apr | 30 to 300 | Neither | Freshness: stale for up to 5 minutes |

The files do not show whether 300 keeps origin load under 40 at the peak. The estimate above gives only a floor of 28 requests per second. The changelog records no origin incident in the seven months since, which suggests the load stays below the point where the origin falls over, but not that it stays below 40.

## What to change

### 1. Refresh the cache on update

In `update_avatar`, after `origin.store` succeeds, write the new picture to `avatar:{user_id}` in the cache. A changed picture is then visible as soon as that write lands, whatever the TTL.

Two details are needed for this to be correct:

- **The fill in `get_avatar` must become "set only if absent"** (Redis `SET NX`; the cache interface has only `get` and `set` today). Otherwise a reader that fetched the old picture just before an update can write it over the new one, where it stays for a whole TTL. I enumerated the orderings of one read against one update. Writing on update with a set-if-absent fill leaves no stale copy. Writing on update with today's plain `set` fill leaves one in 1 of 10 orderings, and so does deleting the key on update instead of writing it.
- **Write the origin first and the cache second**, and retry or fail the update if the cache write fails.

Provided the conditions listed further down hold, this step alone restores the 60-second promise at the current TTL of 300.

### 2. Size the TTL for origin load only

Once step 1 is live, raise the TTL to gain origin headroom. 900 ran for ten weeks (10 February to 21 April) with no origin incident in the changelog, and 3600 was the original value. Choose from a measured Monday-peak origin rate with margin. Say in the comment next to the setting that it is sized for origin load and is not the fix for a staleness complaint.

The resulting design:

| Requirement | Refresh on update | TTL |
|---|---|---|
| FR1 Freshness | Depends on it | Independent in normal operation |
| FR2 Origin load | Independent | Depends on it |

Each requirement now has its own parameter. An update costs no extra origin fetch, because the new picture is already in hand, so tuning one requirement does not move the other.

One link remains, in the failure path: if a refresh is lost, the stale copy lasts one TTL. That is a reason to keep the TTL around an hour, not days.

### 3. Make the tests state the requirements

Both existing tests pass at every TTL in the changelog (I ran them at 3600, 60, 900, 30 and 300), so they could not catch any of the four regressions. `test_new_picture_is_served_after_the_ttl` advances the clock by whatever the TTL is, so it tests the coupling and not the promise.

Replace it with two tests:

- After `update_avatar`, the next read returns the new picture, with the TTL set long. This fails on today's code at every TTL and passes with step 1.
- An update followed by a read adds no origin fetch. This keeps the two requirements independent.

Origin load cannot be proven in a unit test. Track origin fetches per second from this service and alert below 40.

## Conditions the fix depends on

- **Every picture change goes through `update_avatar`.** If the PHP app, an admin or moderation tool, or a batch job writes to the origin directly, those changes still wait a full TTL, and the TTL will be longer than it is now. Those paths must trigger the same refresh.
- **Redis is the only cache.** "Shows everywhere" includes browsers, the mobile apps and any CDN, and these files do not show the HTTP layer. If avatars are cached downstream, refreshing Redis does not reach those copies. The usual answer is a version in the avatar URL that changes on update.
- **The origin returns what it was given.** If it resizes or re-encodes, cache what `origin.fetch` returns after the store instead of the uploaded bytes. That costs one origin request per update.
- **Two updates to one user at the same moment** can reach the cache out of order (2 of 6 orderings in the model) and leave the older picture cached for one TTL. This is rare. If it matters, store a version number with each picture and keep the higher one.

## Separate finding: the TTL does not cap origin load

The TTL controls the average origin rate while the cache is warm. Nothing limits the rate otherwise:

- After a Redis restart, flush or mass eviction, all 900 views per second go to the origin. That is 18 times the rate at which it falls over.
- Concurrent misses for the same avatar each fetch it. `get_avatar` does not combine them.
- A `None` from the origin is never cached, because `get_avatar` treats `None` as a miss. With the test fakes, 100 reads of a user with no picture made 100 origin fetches. If the real origin client returns `None` for such users, their views reach the origin at any TTL.

If 40 requests per second is a hard limit, it needs its own control: a rate cap on origin fetches, one fetch per avatar at a time, and a decision about what a viewer gets when the cap is reached and nothing is cached (a default avatar, or a wait).

This is independent of the flip-flop fix and can be scheduled separately. With step 1 in place the cap would not delay freshness, because updates do not need an origin fetch.

## What would not fix it

Another compromise value, or more origin capacity, still leaves one parameter serving two requirements. The origin would need to take well over 140 requests per second before a TTL of 60 became viable, freshness would still have no margin, and the conflict would return as traffic grows.

## Questions

1. Does anything other than `update_avatar` change pictures on the origin?
2. Are avatars cached after this service, by a CDN, HTTP cache headers or the mobile apps' image cache?
3. Does the origin return exactly the bytes it was given?
4. What does the origin client return for a user with no picture?
5. What is the measured origin rate at the Monday peak with the TTL at 300?
