# Upstream proposal (DRAFT — not filed): `music_assistant.get_library` should act as the calling Home Assistant user

> **Status:** Draft for David to review. Not filed anywhere yet.
> **Target:** home-assistant/core — a pull request touching
> `homeassistant/components/music_assistant/services.py` and
> `tests/components/music_assistant/test_services.py`.
> **Context:** Investigated 2026-12-21 against HA core tag `2026.12.3`,
> Music Assistant server `2.11.1` and `music-assistant-client` `1.8.1`
> (the version pinned by the integration's manifest).

---

## PR title

`Use user_from_context in music_assistant get_library like search does`

## Problem

The Music Assistant integration already acts as the Home Assistant user that
initiated a call, for all of these:

- `music_assistant.search` (`handle_search`, services.py)
- `music_assistant.play_media` and the queue item page of
  `music_assistant.get_queue` (entity services, media_player.py)
- the `media_player/search_media` websocket command (`async_search_media`)

They resolve the acting Music Assistant user with `user_from_context(...)`
when no explicit `username` is given:

```python
# homeassistant/components/music_assistant/helpers.py
def user_from_context(context: Context | None) -> LinkedUser | None:
    """Return the Music Assistant user to act as for the Home Assistant caller."""
    if context is None or context.user_id is None:
        return None
    # required=False: fall back to the default account if the user has no link
    return LinkedUser(
        provider=AuthProviderType.HOME_ASSISTANT,
        user_id=context.user_id,
        required=False,
    )
```

```python
# homeassistant/components/music_assistant/services.py (handle_search)
            user=search_username
            if search_username is not None
            else user_from_context(call.context),
```

The MA server resolves that `LinkedUser` through its provider-link table
(`get_user_by_provider_link`) and, because `required=False`, falls back
softly to no impersonation (the household/default view) when the HA user has
no linked MA user.

`music_assistant.get_library` (`handle_get_library`) is the exception: it
forwards only an explicitly passed `username` and otherwise passes `user=None`:

```python
# homeassistant/components/music_assistant/services.py (handle_get_library)
    username = call.data.get(MusicAssistantServiceArgument.USERNAME)
    base_params = {
        "favorite": call.data.get(MusicAssistantServiceArgument.FAVORITE),
        "search": call.data.get(MusicAssistantServiceArgument.SEARCH),
        "limit": limit,
        "offset": offset,
        "order_by": order_by,
        "user": username,
    }
```

Consequence: library browsing (albums, artists, tracks, radios, playlists,
audiobooks, podcasts — including `favorite: true`) always runs as the
integration's own MA account, even when the call was initiated from the
frontend by a linked Home Assistant user. In multi-user households, library
listings shown to a user (custom cards, dashboards, automations) display the
wrong user's library and favorites, while search and playback initiated from
the same frontend already act as the viewing user. The behaviour is
inconsistent within one integration and surprising: `search` is per-user,
`get_library` is not.

## Proposed change

One line in `handle_get_library`, mirroring `handle_search` exactly:

```diff
     username = call.data.get(MusicAssistantServiceArgument.USERNAME)
     base_params = {
         "favorite": call.data.get(MusicAssistantServiceArgument.FAVORITE),
         "search": call.data.get(MusicAssistantServiceArgument.SEARCH),
         "limit": limit,
         "offset": offset,
         "order_by": order_by,
-        "user": username,
+        "user": username if username is not None else user_from_context(call.context),
     }
```

The surrounding `with catch_user_not_found(username):` stays as it is: it
only converts a `UserNotFoundError` for an *explicit* username into the
translated `invalid_username` error, and the soft `LinkedUser` from the
context never raises (`required=False` resolves to no impersonation instead).

Compatibility notes:

- An explicit `username` still wins — existing behaviour and tests unchanged.
- Calls without a user context (`context.user_id is None`, e.g. older
  callers) still pass `user=None` — unchanged.
- No new server requirement: `music-assistant-client` >= 1.8 already
  serialises a `LinkedUser` (`impersonation_arg` in
  `music_assistant_client/helpers.py`). Against MA server API schema < 44 a
  non-required provider link degrades gracefully to no impersonation (the
  current behaviour); schema >= 44 sends
  `user={"provider": "home_assistant", "user_id": ..., "required": false}`,
  which the server already resolves for `search`, `play_media` and
  `get_queue`. This change only lets `get_library` use the same mechanism.

## Proposed test

Modeled directly on the existing `test_search_action_acts_as_calling_user`
in `tests/components/music_assistant/test_services.py`:

```python
@pytest.mark.parametrize(
    ("user_id", "extra_data", "expected_user"),
    [
        pytest.param(
            MOCK_USER_ID,
            {},
            LinkedUser(
                provider=AuthProviderType.HOME_ASSISTANT,
                user_id=MOCK_USER_ID,
                required=False,
            ),
            id="calling user",
        ),
        pytest.param(None, {}, None, id="no calling user"),
        pytest.param(
            MOCK_USER_ID,
            {MusicAssistantServiceArgument.USERNAME: "user_user"},
            "user_user",
            id="explicit username wins",
        ),
    ],
)
async def test_get_library_action_acts_as_calling_user(
    hass: HomeAssistant,
    music_assistant_client: MagicMock,
    user_id: str | None,
    extra_data: dict[str, str],
    expected_user: LinkedUser | str | None,
) -> None:
    """Test that get_library defaults to the user that called it."""
    entry = await setup_integration_from_fixtures(hass, music_assistant_client)
    # provider-linked impersonation needs server schema 44
    music_assistant_client.server_info.schema_version = 44
    get_albums = music_assistant_client.music.get_library_albums = AsyncMock(
        return_value=[]
    )

    await hass.services.async_call(
        DOMAIN,
        MusicAssistantService.GET_LIBRARY,
        {
            ATTR_CONFIG_ENTRY_ID: entry.entry_id,
            ATTR_MEDIA_TYPE: "album",
            **extra_data,
        },
        blocking=True,
        return_response=True,
        context=Context(user_id=user_id),
    )

    assert get_albums.call_args.kwargs["user"] == expected_user
```

The existing `test_get_library_action_with_username` and
`test_get_library_action_with_unknown_username` keep passing unchanged (an
explicit username is forwarded as before, and `catch_user_not_found` still
translates an unknown explicit username).

## Related observation (out of scope for this PR)

The `media_player/browse_media` websocket path has the same gap, but needs a
larger, cross-repo fix, so it is deliberately not part of the proposal:

- HA core's `websocket_browse_media` (media_player/__init__.py) does not set
  the entity context before calling `async_browse_media` — while
  `websocket_search_media` does (`player.async_set_context(connection.context(msg))`).
- The integration's `async_browse_media` therefore passes no user, and the
  library listings in `media_browser.py` (`build_playlists_listing`,
  `build_albums_listing`, ...) call `mass.music.get_library_*` without one.

Aligning browse would need both a small HA core change (set the context like
search does) and plumbing a `user` through the integration's media_browser
listings. Worth a follow-up issue once this one lands.

---

*Drafted from source inspection of HA core `2026.12.3`, Music Assistant
`2.11.1` and music-assistant-client `1.8.1`. No upstream issue or PR has
been filed.*