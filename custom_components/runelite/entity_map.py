"""Tells the OSRS Hub card which entity ids the RuneLite entities really have.

Entity ids can't be guessed from the username: Home Assistant may put the area name in new ids, and
users can rename entities. The unique ids never change, so the card's keys are derived from those.
"""

from __future__ import annotations

import re
from typing import Any

import voluptuous as vol

from homeassistant.components import websocket_api
from homeassistant.core import HomeAssistant, callback
from homeassistant.helpers import entity_registry as er
from homeassistant.util import slugify

from .const import DOMAIN
from .helpers import sanitize

# Sensors whose key in the card differs from the one in their unique id.
RENAMED_KEYS = {"player_status": "status", "activity": "current_activity"}
# Unique id prefixes the card doesn't use, e.g. activity_zulrah and daily_staves.
KEY_PREFIXES = ("activity_", "daily_")
EVENT_SUFFIX = "_event"


def card_key(domain: str, key: str) -> str:
    """Turn the part of a unique id after 'runelite_<username>_' into the key the card uses."""
    if domain == "event":
        return key.removesuffix(EVENT_SUFFIX)
    if key in RENAMED_KEYS:
        return RENAMED_KEYS[key]
    for prefix in KEY_PREFIXES:
        if key.startswith(prefix):
            # Activity names can hold characters like ' and (), which the card's keys don't have.
            return slugify(key.removeprefix(prefix))
    return key


def _normalize(username: str) -> str:
    """The card accepts the username with spaces, dashes or underscores."""
    return re.sub(r"[\s-]+", "_", username.lower())


@callback
def async_get_entity_map(hass: HomeAssistant, username: str) -> dict[str, dict[str, str]]:
    """Return {"sensor": {key: entity_id}, "event": {key: entity_id}} for an account."""
    result: dict[str, dict[str, str]] = {"sensor": {}, "event": {}}
    registry = er.async_get(hass)
    for entry in hass.config_entries.async_entries(DOMAIN):
        entry_username = entry.data.get("username", "")
        if _normalize(entry_username) != _normalize(username):
            continue
        prefix = sanitize(f"runelite_{entry_username}_")
        for entity in er.async_entries_for_config_entry(registry, entry.entry_id):
            if entity.domain in result and entity.unique_id.startswith(prefix):
                key = card_key(entity.domain, entity.unique_id.removeprefix(prefix))
                result[entity.domain][key] = entity.entity_id
    return result


@websocket_api.websocket_command(
    {
        vol.Required("type"): f"{DOMAIN}/entity_map",
        vol.Required("username"): str,
    }
)
@callback
def ws_entity_map(
    hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]
) -> None:
    """Send the entity ids of an account to the card."""
    connection.send_result(msg["id"], async_get_entity_map(hass, msg["username"]))
