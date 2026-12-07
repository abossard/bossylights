# avatars

Serves profile pictures for the web and mobile apps. Pictures live on the image origin (the old PHP box, `img-origin-1`) and are cached in Redis.

## What this service has to do

- A changed profile picture shows everywhere within 60 seconds. Support promises this to customers (SUP-212).
- The image origin falls over somewhere above 50 requests per second. Keep avatar traffic to the origin under 40 requests per second, also at the Monday peak of about 900 avatar views per second.

## Layout

- `avatars/settings.py`: the cache setting
- `avatars/service.py`: read and update paths
- `tests/test_avatars.py`
- `CHANGELOG.md`
