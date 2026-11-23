Landing page:
    - Simple landing page 
    - Includes a simple title and description/subtitle
    - Includes a button to sign into Google Firebase and then show all Apple Music playlists

Main page:
    - Shows the signed-in Google Firebase username and a logout button in the top left
    - Shows a list of all Apple Music playlists; each item in the list can be selected
        - Could be a column on a left-side pane
        - Each playlist includes its name
        - If a playlist has been marked as "transferred", then include a green checkmark badge to the right of the playlist name (right-aligned)
    - Selecting a playlist will reveal additional options (can use icons and hover text instead of long text buttons)
        - To the right of the playlist name (right-aligned), a "transfer" button
            - When the button is selected and/or the playlist is marked as "transferred", the button is hidden and a green "transferred" badge appears instead. This also applies the green checkmark in the playlists list.
        - Show list of tracks in Apple Music playlist
        - Show equivalent tracklist from YouTube Music
        - Show comparison between YouTube Music and Apple Music version of playlists 
            - Selecting this button should fetch both the Apple Music and YouTube Music tracklists if they have not been previously cached (i.e. the user should not have to select the other action buttons before this one)
    
Tracklist view:
    - Probably not a separate page
    - Include track title, artist, album, length
    - Show 75 tracks at a time; include "next"/"previous" buttons to show more
    - Include a copy to clipboard button, which will copy the full tracklist (not just 75 tracks)

Comparison view: 
    - Probably not a separate page
    - All comparison filters share one expandable panel, arranged in as many columns as the available width allows, without separate filter groups.
    - An "ignore capitalization" checkbox
    - An "ignore question marks (?)" checkbox, disabled by default, removes all "?" characters when comparing titles, artists, and albums
    - An "ignore periods (.)" checkbox, disabled by default, removes all "." characters when comparing titles, artists, and albums
    - A 'Treat "&" and "and" as matching' checkbox, disabled by default, matches ampersands with whole-word "and" in titles, artists, and albums, ignoring whitespace around ampersands (e.g. "R&B" matches "R and B"). Matching "and" is case-insensitive (including "And", "AND", and mixed-case variants), regardless of "Ignore capitalization"; other text remains case-sensitive unless that option is enabled.
    - A filter to ignore symbol substitutions, disabled by default. Normalizes "$", "s", and "S" to "s", and "!", "i", and "I" to "i" in titles, artists, and albums, independent of "Ignore capitalization".
    - An "Ignore featured artists (feat.) in artist/title" checkbox, disabled by default. Ignores the first whole-word "feat." marker and everything after it in artists and titles, including preceding whitespace and an optional opening parenthesis or bracket (e.g. "Artist A feat. Artist B" matches "Artist A", and "Song (feat. Artist B)" matches "Song"). The marker is case-insensitive, independent of "Ignore capitalization"; remaining text stays case-sensitive. Albums are unaffected. This runs before other text filters so ignoring periods does not prevent detection.
    - A 'Treat "thirty" and "30" as matching' checkbox, disabled by default. Normalizes whole-word "thirty" to "30" in titles, artists, and albums, case-insensitively and independently of "Ignore capitalization".
    - "Removed" tracks on the left; "Added" tracks on the right
    - "Removed" and "Added" tracks are determined based on a metadata comparison check. 
        - A track in the YouTube Music playlist which doesn't have a match in Apple Music will be in the "Removed" section
        - A track in the Apple Music playlist which doesn't have a match in YouTube Music will be in the "Added" section
    - Each track includes title, artist, album, length, and index (its position in its playlist, starting with 1)
    - Each track includes a checkbox which will give it a green background color. (Clicking anywhere on the track element will toggle the checkbox and "select" or "unselect" it this way).
    - Each track in the "Removed" column includes a copy to clipboard button that copies the metadata for that track, separated into individual columns.
    - List the total number of "Removed" and "Added" tracks
    - Include a copy to clipboard button, which will copy the full "Removed" and "Added" lists side-by-side
    - Scroll behavior: trackpad scrolling affects both Added & Removed columns together. But each column has up and down arrow buttons to scroll that column individually by one track element/row.

Comparison logic notes:
    - By defualt, in order to consider two tracks as matching, their titles, artists, and albums must match exactly. The duration can vary by up to 6 seconds and still be considered a match.
    - There are various filters to allow for more lenient comparison matching, including:
      - Ignore album matching (i.e. album field is ignored when considering if songs match)
      - Ignore capitalization
      - Ignore question marks
      - Ignore periods
      - Treat "&" and "and" as matching
      - Ignore symbol substitutions (i.e. Treat "$" as "s/S" and "!" as "i/I")
      - Ignore featured artists ("feat." and everything after it in artist and title)
      - Treat "thirty" and "30" as matching (case-insensitive, whole words only)
      - Ignore parentheses
      - Ignore accents & apostrophes

General app usage & architecture notes:
    - This app is only going to be used by me / the developer. It doesn't need overly defensive checks for edge cases that are purely hypothetical or exploitable. The UI can be minimal and functional, and doesn't need to be flashy or overly attention-grabbing. Accessibility does not need to be taken into account and aria-related logic can be omitted.
    - The app isn't intended or planned to be used on mobile / small screens.
    - Changing the authenticated Firebase account mid-session does not need to be supported. After the main page loads, signing out of Google Firebase reloads the app.