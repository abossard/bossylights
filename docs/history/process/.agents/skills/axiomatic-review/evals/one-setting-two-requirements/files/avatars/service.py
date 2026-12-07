"""Read and update profile pictures."""

from avatars import settings


class AvatarService:
    def __init__(self, cache, origin):
        self.cache = cache
        self.origin = origin

    def get_avatar(self, user_id):
        key = f"avatar:{user_id}"
        data = self.cache.get(key)
        if data is None:
            # Cache miss: one request to the image origin.
            data = self.origin.fetch(user_id)
            self.cache.set(key, data, ttl=settings.AVATAR_CACHE_TTL_SECONDS)
        return data

    def update_avatar(self, user_id, data):
        # The new picture is written to the origin. Readers see it when
        # their cached copy expires.
        self.origin.store(user_id, data)
