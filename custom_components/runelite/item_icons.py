"""Local cache for OSRS item icons used by the OSRS Hub card.

Nothing is bundled with the integration. The card asks /runelite_items/<item id>.png for an icon;
the first request downloads it from RuneLite's static cache and stores it under
<config>/.storage/runelite/item_icons/. Every request after that, from any browser or phone, is
served from disk. Users who never open the card never download anything.

The optional service runelite.prefetch_item_icons fills the cache in one go from the account's
synced collection log, farming and inventory/equipment sensors.
"""

from __future__ import annotations

import asyncio
import logging
from pathlib import Path

from aiohttp import ClientError, ClientTimeout, web

from homeassistant.components.http import HomeAssistantView
from homeassistant.core import HomeAssistant, ServiceCall, SupportsResponse
from homeassistant.helpers.aiohttp_client import async_get_clientsession

_LOGGER = logging.getLogger(__name__)

ITEM_ICON_URL = "/runelite_items"
SOURCE_URL = "https://static.runelite.net/cache/item/icon/{}.png"
MAX_ITEM_ID = 200_000  # OSRS item ids are well below this; anything above is refused
BROWSER_CACHE = "public, max-age=2592000"  # 30 days; icons for an item id don't change
PREFETCH_PARALLEL = 6


def _read(path: Path) -> bytes | None:
    try:
        return path.read_bytes()
    except FileNotFoundError:
        return None


def _write(path: Path, data: bytes) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(".tmp")
    tmp.write_bytes(data)
    tmp.replace(path)


def _cached_ids(folder: Path) -> set[int]:
    if not folder.is_dir():
        return set()
    return {int(p.stem) for p in folder.glob("*.png") if p.stem.isdigit()}


class ItemIconCache:
    """Disk cache of item icons, filled from RuneLite's static cache on demand."""

    def __init__(self, hass: HomeAssistant) -> None:
        self.hass = hass
        self.folder = Path(hass.config.path(".storage", "runelite", "item_icons"))
        self._locks: dict[int, asyncio.Lock] = {}

    async def async_get(self, iid: int) -> bytes | None:
        """Return the icon, downloading and storing it first if needed."""
        path = self.folder / f"{iid}.png"
        data = await self.hass.async_add_executor_job(_read, path)
        if data is not None:
            return data
        lock = self._locks.setdefault(iid, asyncio.Lock())
        try:
            async with lock:
                data = await self.hass.async_add_executor_job(_read, path)
                if data is None:
                    data = await self._download(iid)
                    if data is not None:
                        await self.hass.async_add_executor_job(_write, path, data)
        finally:
            self._locks.pop(iid, None)
        return data

    async def _download(self, iid: int) -> bytes | None:
        session = async_get_clientsession(self.hass)
        try:
            async with session.get(SOURCE_URL.format(iid), timeout=ClientTimeout(total=15)) as resp:
                if resp.status != 200 or not resp.content_type.startswith("image/"):
                    return None
                return await resp.read()
        except (ClientError, asyncio.TimeoutError) as err:
            _LOGGER.debug("Could not download item icon %s: %s", iid, err)
            return None

    async def async_prefetch(self, ids: set[int]) -> dict[str, int]:
        """Download every id that isn't cached yet."""
        have = await self.hass.async_add_executor_job(_cached_ids, self.folder)
        todo = sorted(i for i in ids if 0 < i <= MAX_ITEM_ID and i not in have)
        sem = asyncio.Semaphore(PREFETCH_PARALLEL)
        failed = 0

        async def one(iid: int) -> None:
            nonlocal failed
            async with sem:
                if await self.async_get(iid) is None:
                    failed += 1

        await asyncio.gather(*(one(i) for i in todo))
        return {"requested": len(ids), "already_cached": len(ids) - len(todo),
                "downloaded": len(todo) - failed, "failed": failed}


class RuneliteItemIconView(HomeAssistantView):
    """Serve item icons from the local cache."""

    url = ITEM_ICON_URL + "/{item_id}"
    name = "runelite:item_icon"
    # Loaded by <img> tags, which can't send a token. Only serves public game icons for numeric ids.
    requires_auth = False

    def __init__(self, cache: ItemIconCache) -> None:
        self.cache = cache

    async def get(self, request: web.Request, item_id: str) -> web.Response:
        item = item_id.removesuffix(".png")
        if not item.isdigit() or int(item) > MAX_ITEM_ID:
            return web.Response(status=404)
        data = await self.cache.async_get(int(item))
        if data is None:
            return web.Response(status=404, headers={"Cache-Control": "no-store"})
        return web.Response(body=data, content_type="image/png", headers={"Cache-Control": BROWSER_CACHE})


def _ids_from_states(hass: HomeAssistant) -> set[int]:
    """Every item id the RuneLite sensors know about."""
    ids: set[int] = set()

    def add(v) -> None:
        try:
            ids.add(int(v))
        except (TypeError, ValueError):
            pass

    for st in hass.states.async_all("sensor"):
        if not st.entity_id.startswith("sensor.runelite_"):
            continue
        a = st.attributes
        pages = a.get("pages")
        if isinstance(pages, dict):
            for page in pages.values():
                if not isinstance(page, dict):
                    continue
                for v in page.get("item_ids") or []:
                    add(v)
                for it in page.get("items") or []:
                    if isinstance(it, dict):
                        add(it.get("id"))
        add(a.get("crop_item_id"))
        for p in a.get("patches") or []:
            if isinstance(p, dict):
                add(p.get("item_id"))
        for it in a.get("items") or []:
            if isinstance(it, dict):
                add(it.get("id"))
    return ids


def async_setup_item_icons(hass: HomeAssistant, domain: str) -> None:
    """Register the icon endpoint and the prefetch service (once per run)."""
    cache = ItemIconCache(hass)
    hass.http.register_view(RuneliteItemIconView(cache))

    async def prefetch(call: ServiceCall):
        result = await cache.async_prefetch(_ids_from_states(hass))
        _LOGGER.info("RuneLite item icon prefetch: %s", result)
        return result

    hass.services.async_register(
        domain, "prefetch_item_icons", prefetch, supports_response=SupportsResponse.OPTIONAL
    )
