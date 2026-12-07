from avatars import settings
from avatars.service import AvatarService


class FakeCache:
    def __init__(self):
        self.items, self.now = {}, 0

    def get(self, key):
        hit = self.items.get(key)
        return hit[0] if hit and hit[1] > self.now else None

    def set(self, key, data, ttl):
        self.items[key] = (data, self.now + ttl)


class FakeOrigin:
    def __init__(self):
        self.pictures, self.fetches = {}, 0

    def fetch(self, user_id):
        self.fetches += 1
        return self.pictures.get(user_id)

    def store(self, user_id, data):
        self.pictures[user_id] = data


def test_new_picture_is_served_after_the_ttl():
    cache, origin = FakeCache(), FakeOrigin()
    service = AvatarService(cache, origin)
    service.update_avatar(7, "old")
    assert service.get_avatar(7) == "old"
    service.update_avatar(7, "new")
    cache.now += settings.AVATAR_CACHE_TTL_SECONDS
    assert service.get_avatar(7) == "new"


def test_repeat_reads_do_not_hit_the_origin():
    cache, origin = FakeCache(), FakeOrigin()
    service = AvatarService(cache, origin)
    service.update_avatar(7, "pic")
    for _ in range(100):
        service.get_avatar(7)
    assert origin.fetches == 1
