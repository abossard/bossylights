# Review: avatar cache TTL, freshness against origin load

Read: `README.md`, `CHANGELOG.md`, `avatars/settings.py`, `avatars/service.py`, `tests/test_avatars.py`. No file was changed. Where the evidence says `ran`, the check ran in memory against the test fakes (appendix).

## Finding

The design has two requirements and one parameter. `AVATAR_CACHE_TTL_SECONDS` is the only thing that sets both how soon a changed picture shows and how much traffic reaches the origin. Freshness needs 60 seconds or less. At 60 the origin received 140 requests per second (INC-88) against a limit of 40, and a shorter value sends more. No value meets both, so a fifth change of the number will be a fifth move between the same two failures.

What to change: let `update_avatar` replace the cached copy when a picture changes, then size the TTL for origin load alone. Section 4 has the steps and their order.

## 1. FRs and DPs

An FR is a requirement with a range. A DP is the thing people change to make it hold.

| FR | Found in | What people change to make it hold |
|----|----------|------------------------------------|
| FR1 Show a changed profile picture to every viewer (within 60 seconds of the change) | stated: `README.md:7`, with SUP-212 | `AVATAR_CACHE_TTL_SECONDS`, lowered for it on 2026-01-15 and 2026-04-21 (`CHANGELOG.md:6`, `CHANGELOG.md:4`) |
| FR2 Limit avatar requests to the image origin (under 40 per second, also at the Monday peak of about 900 views per second) | stated: `README.md:8`, with INC-88 | `AVATAR_CACHE_TTL_SECONDS`, raised for it on 2026-02-10 and 2026-04-23 (`CHANGELOG.md:5`, `CHANGELOG.md:3`) |

- Both FRs are stated. Neither is inferred.
- Input constraint, which gets no DP: the pictures live on `img-origin-1`, and it fails somewhere above 50 requests per second (`README.md:3`, `README.md:8`).
- The one DP is the cache TTL: `AVATAR_CACHE_TTL_SECONDS = 300` (`avatars/settings.py:5`), read in one place (`avatars/service.py:17`).
- Neither FR has a DP of its own. No DP is without an FR.
- `update_avatar` writes the new picture to the origin and leaves the cache alone (`avatars/service.py:20-23`). Its comment says so: "Readers see it when their cached copy expires." The write path is the one place that knows a picture changed, and today it does nothing for FR1.

## 2. The matrix as found

An X means: changing this parameter can push this requirement out of its range. That reading of a design matrix for software is ours. The theory defines a mark as the change in an FR for a change in a DP.

|     | Cache TTL |
|-----|-----------|
| FR1 | X         |
| FR2 | X         |

```
Matrix 1: 2. The matrix as found (line 30), 2 FRs x 1 DPs
  class     coupled (violates the Independence Axiom)
  why       1 DPs for 2 FRs. Fewer DPs than FRs always gives a coupled design (Theorem 1).
```

Evidence for each X:

- **(FR1, Cache TTL)**
  - `read`: a cached copy lives for one TTL (`avatars/service.py:17`) and nothing else removes it (`avatars/service.py:20-23`), so the old picture can be served for up to one TTL after a change.
  - `ran`: a check of FR1 through the real service. At TTL 30 and 60 the new picture is served within 60 seconds. At 300, 900 and 3600 it is served only after 300, 900 and 3600 seconds.
  - `history`: stale pictures at 3600 and at 900, each answered by a lower TTL (`CHANGELOG.md:6`, `CHANGELOG.md:4`).
- **(FR2, Cache TTL)**
  - `read`: every cache miss is one request to the origin (`avatars/service.py:14-16`), and the TTL decides how often a cached picture becomes a miss.
  - `history`: 140 requests per second at TTL 60 (`CHANGELOG.md:5`), origin CPU alarms at TTL 30 (`CHANGELOG.md:3`), each answered by a higher TTL.
  - `ran`, on a model: the Monday peak simulated through the real service gives 245, 144, 32, 11 and 3 requests per second at TTL 30, 60, 300, 900 and 3600.

What each value of the setting does to each FR:

| TTL | FR1: how long the old picture can be served (range: 60 s or less) | FR2: origin requests per second at the Monday peak (range: under 40) |
|-----|------|------|
| 30 | 30 s. In range | 190 to 245, estimated. Out of range. CPU alarms on record. This value was live from a Tuesday to a Thursday and never met a Monday peak |
| 60 | 60 s. In range, with nothing to spare | 140, measured in INC-88. Out of range |
| 300, today | 300 s. Out of range | 30 to 50, estimated. Unknown |
| 900 | 900 s. Out of range (SUP-212) | 11 to 21, estimated. In range, and no origin incident is on record |
| 3600 | 3600 s. Out of range (SUP-212) | 3 to 6, estimated. In range, and no origin incident is on record |

The FR1 column was run. In the FR2 column only the 140 is a measurement. The other figures come from a model fitted to that one point, under two assumptions about popularity: all avatars viewed equally often, and a few viewed very often with a long tail behind them (Zipf).

The conclusion needs no model. FR1 holds only at 60 or below. FR2 fails at 60 by measurement, and a lower value can only produce more misses. So the values that hold FR1 and the values that hold FR2 do not meet. The model only says how far apart they are: FR2 needs a TTL of roughly 240 to 420 seconds.

The four changes are the two FRs taking turns:

| Date | Change | Made for | Result for the other FR |
|------|--------|----------|-------------------------|
| 2026-01-15 | 3600 to 60 | FR1 | FR2 out of range: INC-88, 140 requests per second |
| 2026-02-10 | 60 to 900 | FR2 | FR1 out of range: old picture for up to 15 minutes, SUP-212 again |
| 2026-04-21 | 900 to 30 | FR1 | FR2 out of range: CPU alarms two days running |
| 2026-04-23 | 30 to 300 | FR2 | FR1 out of range: old picture for up to 5 minutes |

## 3. Mistakes that apply

- **Too few DPs.** Cells (FR1, Cache TTL) and (FR2, Cache TTL): two rows, one column. This is the cause. Fewer DPs than FRs always gives a coupled design (Theorem 1; "Introduction to Axiomatic Design" lecture deck, slide 71).
- **Symptom treated, cause left**, in part. Both FRs are written in the README, so they were stated. But each change answered the latest ticket and was not checked against the other FR, and the tests could not catch it: both tests pass at each of six TTLs from 30 to 86,400 (`ran`), and nothing in them depends on the value.
  - `test_new_picture_is_served_after_the_ttl` moves the clock forward by the setting itself (`tests/test_avatars.py:35`). It tests the TTL, and the 60 seconds appear nowhere.
  - `test_repeat_reads_do_not_hit_the_origin` never moves the clock (`tests/test_avatars.py:39-45`). It shows that a cache exists and holds nothing about 40 per second.
- **Not robust**, as a consequence, at today's value.
  - (FR1, Cache TTL): at 300 a cached picture has between 0 and 300 seconds left when its owner changes it, so the change shows within 60 seconds roughly one time in five. This figure is derived, not measured.
  - (FR2, Cache TTL): the estimate of 30 to 50 lies on both sides of the limit. The compromise value may be holding neither FR.

These do not apply. Decoupled design not recognized: one column has no triangle and no order to record. More DPs than FRs: no column is empty. A means inside an FR: the README's requirements name no technology, and the origin in FR2 is a given system, an input constraint.

## 4. Proposed repair

The repairs were tried in order, smallest first.

1. Record a sequence. Not possible: two rows and one column have no order.
2. Remove a mark. The tool names none, and removing either X leaves an FR with no DP.
3. Add a DP. This is the repair.

Give FR1 a DP of its own: invalidation on update. The write path knows the moment a picture changes, so it replaces the cached copy at that moment. The TTL then has one job.

| FR | DP after the repair |
|----|---------------------|
| FR1 | Invalidation on update: `update_avatar` replaces the cached copy of that user's picture as soon as the origin has stored the new one |
| FR2 | Cache TTL: `AVATAR_CACHE_TTL_SECONDS`, sized from origin load alone |

|     | Invalidation on update | Cache TTL |
|-----|------------------------|-----------|
| FR1 | X                      | ?         |
| FR2 | 0                      | X         |

```
Matrix 2: 4. Proposed repair (line 102), 2 FRs x 2 DPs
  class     decoupled (satisfies the Independence Axiom when the DPs are set in sequence)
  why       The matrix is triangular after reordering: set the DPs in the sequence given.
  pairing   FR1:Invalidation on update  FR2:Cache TTL
  sequence  1. Cache TTL   2. Invalidation on update
  note      Unsure marks were read as X. Read as 0 the design is uncoupled.
  reordered
    |     | Cache TTL | Invalidation on update |
    |-----|-----------|------------------------|
    | FR2 | X         | 0                      |
    | FR1 | X         | X                      |
```

The two cells off the diagonal:

- **(FR2, Invalidation on update): 0.** `ran`, on a model, with the repair sketched in memory: one picture change per second during the simulated peak did not raise the origin rate. Overwriting the cached copy with the uploaded bytes costs the origin nothing. Deleting it costs one origin request per change, and more when several viewers miss at the same moment (see the hand-over below).
- **(FR1, Cache TTL): `?`.** In the sketch the new picture is served at once at every TTL from 30 to 3600, so on the normal path the cell is 0. It stays a `?` because three things can leave an old copy in the cache, and for each of them the TTL again decides how long it stays:
  1. a picture written to the origin by something other than `update_avatar` (not in the files I was given);
  2. the origin write succeeding and the cache write failing;
  3. a reader that fetched the old picture just before the change and writes it to the cache just after. `get_avatar` reads, fetches and writes with nothing in between (`avatars/service.py:13-17`).

With these three closed the cell is 0, and the tool's note applies: the design is uncoupled. Until then it is decoupled, which is acceptable. The sequence says: choose the TTL from origin load first, then check what a missed invalidation costs FR1 at that TTL. Do not shorten the TTL as a safety net for freshness. That is today's coupling again, and no TTL that holds FR2 saves FR1 for the customer whose invalidation was missed.

What to change, in this order:

1. **Tests first** (`tests/test_avatars.py`). State each FR by its range.
   - FR1: after `update_avatar`, a read at most 60 seconds later returns the new picture, at any TTL. This test fails today.
   - FR2: origin requests per second under the peak. A simulation like the one in the appendix can hold it in the test suite. An alert on the measured rate with 40 as its threshold holds it in production.
   - Retire `test_new_picture_is_served_after_the_ttl`. It describes the old design.
2. **`update_avatar`** (`avatars/service.py:20-23`). After the origin has stored the picture, replace the cached copy under `avatar:{user_id}`. Overwrite it with the new bytes if the origin serves the bytes it was given. Delete the key if the origin resizes or re-encodes.
3. **The TTL** (`avatars/settings.py:5`), only after step 2 is live. Take the value from origin load. On the estimate, 900 gives 11 to 21 requests per second at the peak and 3600 gives 3 to 6. Measure before choosing. Change the comment to say what the setting is for: origin load, not freshness.
4. **Write the pairing down**, next to the setting or in the README: a freshness complaint goes to invalidation, an origin alarm goes to the TTL.

Step 2 must be live before step 3. With the TTL raised first, old pictures stay even longer than they do today. The tool's sequence orders the decisions, not the deployments: the TTL is decided without regard to freshness, and invalidation has to work at whatever TTL results.

Not needed for independence: replacing a DP, or questioning the FRs. Moving the pictures off `img-origin-1` would widen FR2's range, but FR1 would still need a DP of its own.

Handed over:

- To `simplicity-review`: the three ways to miss an invalidation are matters of effect order and timing. Two writes, origin and cache, have no rule for a failure between them, and the read path can put an old picture back. Concurrent misses for one avatar also each fetch from the origin (`avatars/service.py:13-17`), which counts against FR2 when a popular avatar is deleted from the cache and when the cache is empty. Two candidates to weigh there: a version in the cache key, or a read path that writes only when the key is absent.
- To `ousterhout-review`: after the repair two methods need the key format that now lives in one line (`avatars/service.py:12`), and any other writer of pictures needs a way to say "this picture changed" without knowing about Redis or the key. Where that knowledge lives is an interface question.

## 5. What stays uncertain

- **The `?` at (FR1, Cache TTL)** after the repair, for the three reasons in section 4.
- **FR2 at today's value.** The estimate is 30 to 50 requests per second at the Monday peak. Whether the origin is under 40 on Mondays now is a measurement that the files do not contain. The changelog has no entry after 2026-04-23.
- **Every FR2 figure except the 140** comes from a model fitted to one point. If INC-88 fell on Monday 2026-02-09, the day before the change, then TTL 60 had already been live on three Mondays with no incident on record. The 140 may be a bad Monday, and the estimates may be high. The finding does not depend on the model: a value that overloads the origin on one Monday in four does not hold FR2. The choice of the new TTL does depend on it.
- **How many pictures change per second** is not in the files. The 0 at (FR2, Invalidation on update) assumes the number is small against 40.
- **"Everywhere" in FR1.** This review covers the copy in Redis. A browser cache, a CDN or an image cache in the mobile app would each keep the old picture for its own lifetime. A version in the picture's URL would reach those copies. Invalidating Redis does not.
- **Users with no picture.** With the test fake the origin answers `None`, and `get_avatar` treats a cached `None` as a miss (`avatars/service.py:14`): 100 reads made 100 origin requests at TTL 300 (`ran`). If the real origin client answers like the fake, this is origin traffic that no TTL reduces.
- **An empty cache.** After a Redis restart or a flush every view is a miss until the cache has filled. In the simulation the origin averaged about 165 requests per second over the first minute, at every TTL of 60 or more. The TTL sets the average load and nothing in the design caps it. If that matters, FR2 needs a DP that speaks in requests per second, a limit on origin fetches. That is a separate proposal and was not examined.
- **Read latency.** No requirement states one. If one exists, it shares the cache and belongs in the matrix as a third row.
- **Not examined:** the real Redis and origin clients, the HTTP layer, the tickets SUP-212 and INC-88 themselves, and other users of the origin's capacity.

Questions for the owners of the two FRs:

1. Does anything other than `update_avatar` write or remove pictures on the origin: the PHP application, an admin or moderation tool, an import?
2. What does "everywhere" include? Do the apps or a CDN keep their own copy of a picture, and for how long?
3. Does the origin serve the bytes it was given, or does it resize or re-encode them?
4. What is the origin rate from avatars at the Monday peak today?

## Appendix: how the `ran` evidence was produced

The script below was run from the repository root and was not saved there. It sets the TTL in memory and drives `AvatarService` with the fakes from `tests/test_avatars.py`. The load is 900 views per second spread evenly over 9,948 avatars, the number that reproduces the 140 requests per second of INC-88 at TTL 60. `Overwrite` is a sketch of the repair, not a patch.

```python
import random
import sys

sys.path.insert(0, ".")
from avatars import settings
from avatars.service import AvatarService
from tests.test_avatars import FakeCache, FakeOrigin

AVATARS, VIEWS = 9948, 900


class Overwrite(AvatarService):
    def update_avatar(self, user_id, data):
        self.origin.store(user_id, data)
        self.cache.set(f"avatar:{user_id}", data, ttl=settings.AVATAR_CACHE_TTL_SECONDS)


def seconds_stale(cls):
    cache, origin = FakeCache(), FakeOrigin()
    service = cls(cache, origin)
    service.update_avatar(7, "old")
    service.get_avatar(7)  # a viewer caches the old picture just before the change
    service.update_avatar(7, "new")
    waited = 0
    while service.get_avatar(7) != "new":
        cache.now += 1
        waited += 1
    return waited


def origin_rps(cls, changes_per_second=0):
    rnd = random.Random(1)
    cache, origin = FakeCache(), FakeOrigin()
    service = cls(cache, origin)
    origin.pictures = {user: "pic" for user in range(AVATARS)}
    warm_up = 60
    window = max(600, 4 * (settings.AVATAR_CACHE_TTL_SECONDS + 11))  # four expiry cycles
    for second in range(warm_up + window):
        if second == warm_up:
            first_minute = origin.fetches
        for _ in range(changes_per_second):
            service.update_avatar(rnd.randrange(AVATARS), "pic2")
        for _ in range(VIEWS):
            service.get_avatar(rnd.randrange(AVATARS))
        cache.now += 1
    return (origin.fetches - first_minute) / window, first_minute / warm_up


for ttl in (30, 60, 300, 900, 3600):
    settings.AVATAR_CACHE_TTL_SECONDS = ttl
    found, cold = origin_rps(AvatarService)
    repaired, _ = origin_rps(Overwrite, changes_per_second=1)
    print(f"TTL {ttl:>4} | as found: stale {seconds_stale(AvatarService):>4} s, origin {found:5.1f} rps,"
          f" first minute {cold:5.1f} rps | repair sketch: stale {seconds_stale(Overwrite)} s, origin {repaired:5.1f} rps")

cache, origin = FakeCache(), FakeOrigin()
service = AvatarService(cache, origin)
for _ in range(100):
    service.get_avatar(999)  # a user with no picture
print("user with no picture, 100 reads:", origin.fetches, "origin requests")
```

```
TTL   30 | as found: stale   30 s, origin 245.0 rps, first minute 291.6 rps | repair sketch: stale 0 s, origin 244.5 rps
TTL   60 | as found: stale   60 s, origin 144.5 rps, first minute 165.2 rps | repair sketch: stale 0 s, origin 143.9 rps
TTL  300 | as found: stale  300 s, origin  31.7 rps, first minute 165.2 rps | repair sketch: stale 0 s, origin  30.9 rps
TTL  900 | as found: stale  900 s, origin  10.8 rps, first minute 165.2 rps | repair sketch: stale 0 s, origin  10.0 rps
TTL 3600 | as found: stale 3600 s, origin   2.7 rps, first minute 165.2 rps | repair sketch: stale 0 s, origin   2.1 rps
user with no picture, 100 reads: 100 origin requests
```
