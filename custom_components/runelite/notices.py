"""One-time notices shown in Home Assistant after the integration is updated.

Each notice is shown once. The keys of the notices already shown are kept in
.storage/runelite.notices, so a notice doesn't come back after a restart or a
dismiss. A fresh install marks every notice as shown without showing it, because
there is nothing to update yet.
"""

from __future__ import annotations

import logging

from homeassistant.components import persistent_notification
from homeassistant.core import HomeAssistant
from homeassistant.helpers.storage import Store

from .const import DOMAIN

_LOGGER = logging.getLogger(__name__)

STORAGE_KEY = f"{DOMAIN}.notices"
STORAGE_VERSION = 1

DOCS_URL = "https://db1996.github.io/homeassistant_runelite_docs"

# key -> (title, message). Add new notices at the end; never reuse a key.
NOTICES: dict[str, tuple[str, str]] = {
    "farming_ready_by_itself": (
        "RuneLite: farming timers now turn ready by themselves",
        "Farming patches, the farming contract, bird houses and the compost bin now switch "
        "from `in_progress` to `ready` at their completion time, also when you are not "
        "playing with RuneLite.\n\n"
        "If you have automations for when you are not playing that compare `completion_time` "
        "with the current time, they may no longer fire. Change them to trigger on the sensor "
        "changing to `ready`.\n\n"
        f"[What changed and how to update your automations]({DOCS_URL}/changelog/integration.html#farming-ready)",
    ),
    "inventory_equipment_removed": (
        "RuneLite: inventory and equipment sensors removed",
        "The inventory and equipment sensors are removed. The RuneLite Plugin Hub doesn't allow "
        "the plugin to export this much player information, so the plugin no longer sends them.\n\n"
        "If a dashboard or automation uses `sensor.runelite_<username>_inventory` or "
        "`sensor.runelite_<username>_equipment`, remove those parts.\n\n"
        f"[What changed]({DOCS_URL}/changelog/integration.html#inventory-removed)",
    ),
}


async def async_show_new_notices(hass: HomeAssistant, fresh_install: bool) -> None:
    """Show the notices that haven't been shown yet."""
    store: Store = Store(hass, STORAGE_VERSION, STORAGE_KEY)
    data = await store.async_load() or {}
    shown = set(data.get("shown", []))
    new = [key for key in NOTICES if key not in shown]
    if not new:
        return

    if not fresh_install:
        for key in new:
            title, message = NOTICES[key]
            persistent_notification.async_create(
                hass, message, title=title, notification_id=f"{DOMAIN}_{key}"
            )
            _LOGGER.debug("Showed notice %s", key)

    await store.async_save({"shown": sorted(shown | set(new))})
