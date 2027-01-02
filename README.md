# ShinaYuu Music 2.2.8

## Spatial Home

Home now uses the original dashboard, playlist shelf and playback controls. The clock, daily quote, personal images and videos, listening stats, four shortcuts, and DIY settings work in the same space as the particle stage. Click an empty area to return to the stage. Select the Home icon to reopen the dashboard.

- The planet button next to the quote controls switches the new space backdrop on or off. A custom background, MV or Wallpaper Engine takes precedence.
- The ringed planet uses the existing Three.js renderer. Reduced motion stops the planet animation and card tilt. A static rendering is available when WebGL is unavailable.
- Use **DIY** for the six settings tabs. Hover near the bottom edge or use the original player controls button on Home to open the transport.

## Search, playback and lyrics

- **All** shows each catalog as it responds. Use the source tabs in DIY mode for Spotify, YouTube Music or YouTube Video. Scrolling loads more results. The app reuses recently viewed results in memory.
- **MV** switches to the YouTube video and keeps it in sync with playback. The app can reuse a matching video rendition from the active track, try a different format and play unencrypted HLS through the local proxy. After an early video failure, the app checks once for matching video returned with the playing audio. A failed HLS stream can fall back to a direct source. The embedded YouTube player remains available when the video allows embedding. You can also select it under **DIY → Appearance → MV**. Playback restrictions still apply.
- Seeking moves the 3D stage and desktop lyrics to the selected cue, including the highlight within a word when the source provides word timing. Seeking back into an instrumental intro clears the previous line until the first cue. Manual timing adjustments apply to both displays.
- Lyrics prefer timestamps from the selected recording. The app checks the artist, edition, track length and cue order before using other catalogs such as QQ Music or NetEase. A music video with a different intro needs its own captions or successful alignment. If timing cannot be verified, the app can show text without highlighting it.

## Spotify playlists

Sign in to Spotify, open Playlists and select a playlist to view its tracks. Choose **Play playlist** to start at the beginning or select a track to start there. Tracks keep their playlist order, including repeats. The player skips unavailable entries and loads additional pages as needed. Turn off shuffle to follow the original order.

Spotify can restrict access to the items of a followed playlist. When possible, **Play playlist** starts the playlist on the in-app Spotify device. Spotify then manages the queue, so the app displays the current track and supports Next and Previous when permitted. Playback requires Spotify Premium and a valid app authorization.

## Windows sign-in and playback

Google login opens the system browser and returns to the app through a loopback redirect using PKCE. The source contains the public OAuth client ID. The user can configure their own Google Desktop client in settings. For a packaged Desktop client, provide the paired `YOUTUBE_CLIENT_ID` and `YOUTUBE_CLIENT_SECRET` at build time and set `SHINAYUU_BUNDLE_DESKTOP_OAUTH=1`. Anyone with the resulting installer or resource patch can read those values. Never bundle a confidential web application credential.

The prepackaged installer verifies CastLabs VMP before creating NSIS. A changed executable requires production signing through the standard release command. Authenticode for the installer is a separate step.

## 2.2.2 video, Discord artwork and updater hotfix

- MV quality `MAX` requests the highest source formats available rather than capping selection at 4320p/60fps. Actual quality still depends on the formats YouTube exposes to the selected client and on the renderer/device decoding support.
- MV resolution uses a dedicated yt-dlp video-client profile; metadata obtained by the audio resolver is not reused for MV format selection.
- Diagnostics log the selected format, resolution, frame rate and codec without exposing signed stream URLs. YouTube audio resolver ordering is unchanged.

## Sửa chính

- Cho phép quyền Electron `mediaKeySystem` chỉ với tài liệu ShinaYuu local và frame Spotify tin cậy.
- Chờ `components.whenReady()` của Castlabs trước khi tạo BrowserWindow đầu tiên.
- Sửa renderer gọi đúng `getShinaYuuRuntimeStatus()` và trả trạng thái `widevineReady` thật qua IPC.
- Cập nhật Castlabs Electron ECS từ `42.5.2+wvcus` lên `42.8.0+wvcus`.
- Thêm Permissions-Policy cho autoplay/encrypted-media trên trang loopback của app.
- Đưa lỗi SDK Spotify ra terminal dưới dạng `[SpotifyHost] <error_type>: <message>`.
- Giữ nguyên loop guard của 2.1.5, YouTube, AutoMix, lyrics, Discord và UI/UX.

## Log cần thấy

```text
[SpotifyDRM] Castlabs components ready: ...
[SpotifyDRM] mediaKeySystem allowed requester=... embedder=...
[SpotifyDRM] runtime ready castlabs=42.8.0+wvcus components=true
[SpotifyHost] ready device=...
```

Nếu terminal hiện `account_error`, hãy kiểm tra tài khoản Spotify Premium, Client ID và Users Management trong Spotify Developer Dashboard.

## Chạy source

```bat
npm ci
npm start
```

Spotify trực tiếp yêu cầu tài khoản Premium, Spotify Client ID đã cấu hình và phiên đăng nhập có đủ các scope playback.

## Dấu hiệu log đúng

Khi chọn một bài, log bình thường chỉ nên có một dòng tương tự:

```text
[SpotifyPlayback] request=... target=spotify:track:... device=... position=0 reason=exact-start
```

`exact-retry-2` hoặc `exact-retry-3` chỉ xuất hiện khi lần phát trước thực sự không được SDK xác nhận. Không được xuất hiện chuỗi request mới liên tục ở vị trí 0–1000 ms.

## Build Windows

```bat
npm ci
npm run release:win
```

Installer dự kiến:

```text
ShinaYuu-Music-2.2.8-Setup.exe
```

## Phiên bản

```text
Package version : 2.2.8
Display version : 2.2.8
Build version   : 2.2.8.0
```

## Windows release 2.2.8

### Full installer

```powershell
npm run release:win:skip-tests
```

### Full installer + patch from the previous source

```powershell
npm run release:win:patch -- "D:\ShinaYuu\Release-Base\ShinaYuu-Music-2.2.7-SOURCE.zip"
```

The installer is written to `dist\ShinaYuu-Music-2.2.8-Setup.exe`. Patch files are written to `dist\updates\` and use the `2.2.7-to-2.2.8` naming pattern.

### Patch only

```powershell
npm run patch -- "D:\ShinaYuu\Release-Base\ShinaYuu-Music-2.2.7-SOURCE.zip"
```

## Acknowledgments

Mineradio was originally designed and developed by XxHuberrr, and is now being maintained and localized for global users by x.kihuh. Special thanks to **emily**, who co-created early concepts for the visual foundation and inspired the optimization direction for the `emily` visual preset.

We also want to thank akimiya7742 and MIKUHOLIC for their support during the development of the application.

## Copyright and License

Copyright (C) 2026 XxHuberrr.
Copyright (C) 2026 X.kihuh (For modifications and maintenance).
ShinaYuu Music is licensed under `GPL-3.0-only`. Redistribution of source or binaries must preserve the license, copyright notices, attribution, and the corresponding source obligations described by GPLv3.
This project is licensed under the GPL-3.0 License. See the [LICENSE](./LICENSE) file for details.

The ShinaYuu Logo, the name "ShinaYuu," the UI visual design, and original visual assets belong entirely to the original author. Third-party dependencies and services follow their respective open-source licenses and terms of service.
