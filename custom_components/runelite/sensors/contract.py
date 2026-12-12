from homeassistant.components.sensor import SensorEntity
from homeassistant.helpers.restore_state import RestoreEntity
from datetime import datetime, timezone
from ..helpers import sanitize
from custom_components.runelite.const import DOMAIN
from homeassistant.helpers.entity import DeviceInfo
from .completion_timer import CompletionTimerMixin

class FarmingContractSensor(CompletionTimerMixin, SensorEntity, RestoreEntity):
    """Representation of a farming contract for a specific user."""

    def __init__(self, username: str) -> None:
        super().__init__()
        self._username = username
        self._attr_unique_id = sanitize(f"runelite_{username}_farming_contract")
        self._attr_name = "Farming Contract"
        self._attr_has_entity_name = True
        self._status = None
        self._completion_time = None
        self._patch_type = None
        self._crop_type = None
        self._crop_item_id = None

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
        return {
            "status": self._status,
            "completion_time": self._completion_time,
            "patch_type": self._patch_type,
            "crop_type": self._crop_type,
            "crop_item_id": self._crop_item_id,
        }
    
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
            self._crop_type = last_state.attributes.get("crop_type")
            self._crop_item_id = last_state.attributes.get("crop_item_id")
            self._patch_type = last_state.attributes.get("patch_type")
            self._status = last_state.attributes.get("status")
            if "completion_time" in last_state.attributes and last_state.attributes["completion_time"] is not None:
                try:
                    self._completion_time = datetime.fromisoformat(
                        last_state.attributes["completion_time"]
                    ).replace(tzinfo=timezone.utc)
                except ValueError:
                    self._completion_time = None
    
        self._schedule_ready()

    async def async_update(self) -> None:
        pass

    async def update_data(self, data: dict) -> None:
        self._completion_time = data.get("completion_time", self._completion_time)
        self._patch_type = data.get("patch_type", self._patch_type)
        self._crop_type = data.get("crop_type", self._crop_type)
        self._crop_item_id = data.get("crop_item_id", self._crop_item_id)
        self._status = data.get("status", self._status)
        self._schedule_ready()
        self.async_schedule_update_ha_state()
