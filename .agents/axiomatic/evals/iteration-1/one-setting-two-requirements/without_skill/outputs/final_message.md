The review is written, and the short answer is that no TTL value will end the flip-flop. The one setting is the only control for both requirements, and the ranges they need do not overlap.

- **Freshness** needs a TTL of 60 seconds or less, because `update_avatar` writes only to the origin and readers wait for their cached copy to expire.
- **Origin load** needs about 210 seconds or more. That is a floor worked out from the one measurement in the changelog (140 requests per second at TTL 60 during INC-88), so the real threshold may be higher.

At the current TTL of 300, the 60-second promise from SUP-212 is being missed now: a changed picture can take up to 5 minutes to show.

What to change, in order:

1. **Refresh the cache on update.** After `origin.store` succeeds, write the new picture into the cache, and make the fill in `get_avatar` "set only if absent" so a racing reader cannot put the old picture back.
2. **Size the TTL for origin load only**, once step 1 is live. 900 ran for ten weeks with no origin incident in the changelog; 3600 was the original.
3. **Rewrite the tests to state the requirements.** Both existing tests pass at every TTL in the changelog, so they could not catch any of the four regressions.

The review also covers a separate finding: the TTL only controls average origin load while the cache is warm. After a Redis restart all 900 views per second reach the origin, and nothing caps that.

I did not edit the code. I ran the existing tests with the TTL patched in memory and modelled the proposed change in a scratch script; I have no production measurements.

Questions that decide whether step 1 is enough on its own:

1. Does anything other than `update_avatar` change pictures on the origin (the PHP app, an admin tool, a batch job)?
2. Are avatars cached after this service, by a CDN, HTTP cache headers or the mobile apps?
3. Does the origin return exactly the bytes it was given, or does it resize or re-encode?
4. What does the origin client return for a user with no picture? In the test fakes it returns `None`, which `get_avatar` never caches.
5. What is the measured origin rate at the Monday peak with the TTL at 300?

Files are in /tmp/claude-0/-home-user/71edb29e-c92d-5604-8c35-544a5e20d011/scratchpad/evalruns/iteration-1/one-setting-two-requirements/without_skill/outputs:
- review.md
