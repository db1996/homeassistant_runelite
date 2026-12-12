from homeassistant.components.sensor import SensorEntity
from homeassistant.helpers.restore_state import RestoreEntity
from datetime import datetime, timezone
import logging
from ..helpers import sanitize
from custom_components.runelite.const import DOMAIN
from homeassistant.helpers.entity import DeviceInfo
from .completion_timer import CompletionTimerMixin

_LOGGER = logging.getLogger(__name__)

class FarmingPatchTypeSensor(CompletionTimerMixin, SensorEntity, RestoreEntity):
    """Representation of a specific type of farming patch with its data."""

    # The per-location list can be long and changes often; keep it out of the recorder.
    _unrecorded_attributes = frozenset({"patches", "growth_ticks", "growth_ticks_days"})

    def __init__(
        self, username: str, patch_type: str, patch_data: dict
    ) -> None:
        self._username = username
        self._patch_type = patch_type
        self._attr_unique_id = sanitize(f"runelite_{username}_{patch_type}_patch")
        self._attr_name = f"{patch_type.replace('_', ' ').capitalize()} Patch"
        self._attr_has_entity_name = True
        self._cycle_length_minutes = patch_data.get("cycle_length_minutes")
        self._global_cycles = patch_data.get("global_cycles")
        self._growth_ticks = patch_data.get("growth_ticks")
        self._status = None
        self._growth_ticks_days = patch_data.get("growth_ticks_days")
        self._completion_time = None
        self._crop_type = None
        self._crop_item_id = None
        self._patches = None

    @property
    def name(self) -> str:
        return self._attr_name

    @property
    def unique_id(self) -> str:
        return self._attr_unique_id

    @property
    def state(self):
        return self._status

    @property
    def extra_state_attributes(self):
        attributes = {
            "status": self._status,
            "completion_time": self._completion_time,
            "patch_type": self._patch_type,
            "crop_type": self._crop_type,
            "crop_item_id": self._crop_item_id,
            "cycle_length_minutes": self._cycle_length_minutes,
        }
        if self._global_cycles is not None:
            attributes["global_cycles"] = self._global_cycles
        if self._growth_ticks is not None:
            attributes["growth_ticks"] = self._growth_ticks
        if self._growth_ticks_days is not None:
            attributes["growth_ticks_days"] = self._growth_ticks_days
        if self._patches is not None:
            attributes["patches"] = self._patches
        return attributes
    
    @property
    def device_info(self) -> DeviceInfo:
        return DeviceInfo(
            identifiers={(DOMAIN, sanitize(self._username))},
            name=f"RuneLite ({self._username})",
            manufacturer="RuneLite",
            model="Old School RuneScape",
            entry_type=None,  # Could be "service" or "gateway", but None is fine for a player
        )
    
    async def async_added_to_hass(self) -> None:
        await super().async_added_to_hass()
        last_state = await self.async_get_last_state()
        if last_state:
            self._status = last_state.state
            self._crop_type = last_state.attributes.get("crop_type")
            self._crop_item_id = last_state.attributes.get("crop_item_id")
            self._patches = last_state.attributes.get("patches")
            if "completion_time" in last_state.attributes and last_state.attributes["completion_time"] is not None:
                _LOGGER.debug("Restoring completion time: %s", last_state.attributes["completion_time"])
                self._completion_time = datetime.fromisoformat(
                    last_state.attributes["completion_time"]
                ).replace(tzinfo=timezone.utc)

        self._schedule_ready()

    async def async_update(self) -> None:
        pass

    async def update_data(self, data: dict) -> None:
        self._completion_time = data.get("completion_time", self._completion_time)
        if "crop_type" in data:
            self._crop_type = data.get("crop_type")
        if "crop_item_id" in data:
            self._crop_item_id = data.get("crop_item_id")
        if "patches" in data:
            self._patches = data.get("patches")
        self._status = data.get("status", self._status)
        self._schedule_ready()
        self.async_schedule_update_ha_state()
