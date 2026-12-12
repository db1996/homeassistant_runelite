"""Shared logic for sensors that count down to a completion time (farming patches, contract, bird houses, compost).

A sensor that is "in_progress" switches itself to "ready" when its completion time passes,
so it is correct even when the game (and so the plugin) is not running.
"""
from datetime import datetime, timezone
import logging

from homeassistant.core import callback
from homeassistant.helpers.event import async_track_point_in_utc_time
from homeassistant.util import dt as dt_util

_LOGGER = logging.getLogger(__name__)

STATUS_IN_PROGRESS = "in_progress"
STATUS_READY = "ready"


def to_utc(value):
    """Completion time as an aware UTC datetime, or None. Naive times are taken as UTC."""
    if value is None or value == "":
        return None
    if isinstance(value, str):
        parsed = dt_util.parse_datetime(value)
        if parsed is None:
            _LOGGER.warning("Ignoring completion time that is not a date: %s", value)
            return None
        value = parsed
    if not isinstance(value, datetime):
        return None
    if value.tzinfo is None:
        return value.replace(tzinfo=timezone.utc)
    return value.astimezone(timezone.utc)


class CompletionTimerMixin:
    """Mix into a sensor that has self._status and self._completion_time.

    Call self._schedule_ready() after the status or completion time changes, and after restoring.
    """

    _unsub_ready = None

    def _schedule_ready(self) -> None:
        """Mark as ready now if the time has passed, otherwise schedule it."""
        if self._unsub_ready:
            self._unsub_ready()
            self._unsub_ready = None
        self._completion_time = to_utc(self._completion_time)
        if self._status != STATUS_IN_PROGRESS or self._completion_time is None:
            return
        if self._completion_time <= dt_util.utcnow():
            self._status = STATUS_READY
            return
        self._unsub_ready = async_track_point_in_utc_time(self.hass, self._handle_ready, self._completion_time)

    @callback
    def _handle_ready(self, _now) -> None:
        self._unsub_ready = None
        if self._status == STATUS_IN_PROGRESS:
            self._status = STATUS_READY
            self.async_write_ha_state()

    async def async_will_remove_from_hass(self) -> None:
        if self._unsub_ready:
            self._unsub_ready()
            self._unsub_ready = None
        await super().async_will_remove_from_hass()
