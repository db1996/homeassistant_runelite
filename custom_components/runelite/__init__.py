"""The RuneLite Farming integration."""

from __future__ import annotations

import logging
import re
from pathlib import Path

from homeassistant.components import frontend, panel_custom, websocket_api
from homeassistant.components.http import StaticPathConfig
from homeassistant.config_entries import ConfigEntry
from homeassistant.const import Platform
from homeassistant.core import HomeAssistant
from .services import RuneLiteFarmingServices  # Import the service registration function
from homeassistant.helpers import config_validation as cv
from homeassistant.helpers import entity_registry as er
from .helpers import sanitize
from .coordinator import OsrsHighscoresCoordinator
from .entity_map import ws_entity_map
from .item_icons import async_setup_item_icons
from .notices import async_show_new_notices

from .const import DOMAIN, CONF_SHOW_SIDEBAR_PANEL, DEFAULT_SHOW_SIDEBAR_PANEL

_LOGGER = logging.getLogger(__name__)

DOMAIN = "runelite"
PLATFORMS = [Platform.SENSOR, Platform.EVENT]
CONFIG_SCHEMA = cv.config_entry_only_config_schema(DOMAIN)

# The OSRS Hub card and its assets are served by the integration from this url.
FRONTEND_URL = "/runelite_frontend"
FRONTEND_DIR = Path(__file__).parent / "frontend"
PANEL_ELEMENT = "osrs-hub-panel"
PANEL_ICON = "mdi:sword-cross"
# Bump this when the files in frontend/ change, so browsers fetch the new panel script.
FRONTEND_VERSION = "0.6.4"

# Sensors that were removed from the integration; their registry entries are cleaned up on setup.
# Inventory and equipment: the Plugin Hub doesn't allow the plugin to export them.
REMOVED_SENSORS = ("inventory", "equipment")


def panel_url_path(username: str) -> str:
    """Sidebar url for an account, e.g. 'osrs-thebossim'."""
    return "osrs-" + (re.sub(r"[^a-z0-9]+", "-", username.lower()).strip("-") or "account")


async def async_setup_entry(hass: HomeAssistant, entry: ConfigEntry) -> bool:
    """Set up RuneLite Farming from a config entry."""
    username = entry.data["username"]
    hass.data.setdefault(DOMAIN, {})[entry.entry_id] = {"username": username, "entities": {}} # Initialize entities

    # Initialize and store the coordinator for the new sensor
    coordinator = OsrsHighscoresCoordinator(hass, username)
    await coordinator.async_config_entry_first_refresh()
    hass.data[DOMAIN][entry.entry_id]["coordinator"] = coordinator

    _remove_old_entities(hass, username)
    await hass.config_entries.async_forward_entry_setups(entry, PLATFORMS)
    RuneLiteFarmingServices(hass, entry)  # Register the services

    await _async_register_static(hass)

    if entry.options.get(CONF_SHOW_SIDEBAR_PANEL, DEFAULT_SHOW_SIDEBAR_PANEL):
        await _async_register_panel(hass, entry)

    entry.async_on_unload(entry.add_update_listener(config_entry_update_listener))

    return True


def _remove_old_entities(hass: HomeAssistant, username: str) -> None:
    """Remove the registry entries of sensors this integration no longer creates."""
    registry = er.async_get(hass)
    for key in REMOVED_SENSORS:
        entity_id = registry.async_get_entity_id(
            "sensor", DOMAIN, sanitize(f"runelite_{username}_{key}")
        )
        if entity_id:
            _LOGGER.info("Removing %s: the integration no longer provides it", entity_id)
            registry.async_remove(entity_id)


async def _async_register_static(hass: HomeAssistant) -> None:
    """Serve the card files and the item icon cache once per Home Assistant run.

    Always registered (not only with the sidebar panel), so dashboards using the card keep working.
    """
    if hass.data.get(f"{DOMAIN}_frontend_registered"):
        return
    await hass.http.async_register_static_paths(
        [StaticPathConfig(FRONTEND_URL, str(FRONTEND_DIR), False)]
    )
    async_setup_item_icons(hass, DOMAIN)
    hass.data[f"{DOMAIN}_frontend_registered"] = True


async def _async_register_panel(hass: HomeAssistant, entry: ConfigEntry) -> None:
    """Add the OSRS Hub sidebar entry for this account."""
    username = entry.data["username"]
    url_path = panel_url_path(username)
    _remove_panel(hass, url_path)  # in case a previous setup left it behind
    await panel_custom.async_register_panel(
        hass,
        frontend_url_path=url_path,
        webcomponent_name=PANEL_ELEMENT,
        sidebar_title=f"OSRS {entry.title or username}",
        sidebar_icon=PANEL_ICON,
        module_url=f"{FRONTEND_URL}/osrs-hub-panel.js?v={FRONTEND_VERSION}",
        embed_iframe=False,
        require_admin=False,
        config={
            "username": username,
            "asset_base": f"{FRONTEND_URL}/",
            "startup_messages": [
                "This sidebar entry is added by the RuneLite integration. To hide it, go to "
                "<b>Settings &gt; Devices &amp; services &gt; RuneLite</b>, open this account's "
                "<b>Configure</b> and turn off <b>Show OSRS Hub in the sidebar</b>."
            ],
        },
    )
    hass.data[DOMAIN][entry.entry_id]["panel"] = url_path


def _remove_panel(hass: HomeAssistant, url_path: str) -> None:
    if url_path in hass.data.get("frontend_panels", {}):
        frontend.async_remove_panel(hass, url_path)


async def config_entry_update_listener(hass: HomeAssistant, entry: ConfigEntry) -> None:
    """Update listener, called when the config entry options are changed."""
    await hass.config_entries.async_reload(entry.entry_id)


async def async_unload_entry(hass: HomeAssistant, entry: ConfigEntry) -> bool:
    """Unload a config entry."""
    unload_ok = await hass.config_entries.async_unload_platforms(entry, PLATFORMS)
    if unload_ok:
        data = hass.data[DOMAIN].pop(entry.entry_id)
        if data.get("panel"):
            _remove_panel(hass, data["panel"])
    return unload_ok


async def async_setup(hass: HomeAssistant, config: dict):
    """Set up the RuneLite Farming component (for YAML import)."""
    websocket_api.async_register_command(hass, ws_entity_map)
    # Runs once per start. Without config entries yet, this is a fresh install
    # and the update notices don't apply.
    fresh_install = not hass.config_entries.async_entries(DOMAIN)
    await async_show_new_notices(hass, fresh_install)
    if DOMAIN in config:
        for entry_config in config[DOMAIN]:
            hass.async_create_task(
                hass.config_entries.flow.async_init(
                    DOMAIN, context={"source": "import"}, data=entry_config
                )
            )
    return True
