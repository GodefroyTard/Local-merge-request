## ADDED Requirements

### Requirement: Ownership of severity and thread deletion
Author `user` SHALL be able to change any thread's severity and delete any thread. Author `claude` SHALL change the severity only of threads whose first message it wrote, and SHALL delete a thread only when every message of the thread is its own.

#### Scenario: Claude changes the severity of a user thread
- **WHEN** `claude` sets the severity of a thread started by `user`
- **THEN** the change is refused and the thread is unchanged

#### Scenario: Claude deletes its own thread
- **WHEN** `claude` deletes a thread containing only `claude` messages
- **THEN** the thread is removed from storage

### Requirement: Working-tree files stay inside the repository
Anchor paths SHALL be stored relative to the repository root in POSIX form, whether given relative or absolute. Reading a working-tree file for an anchor and writing a suggestion SHALL refuse paths that resolve outside the repository, including through symbolic links.

#### Scenario: Normalized path
- **WHEN** a thread is created on `./src/a.py` or on the absolute path of that file
- **THEN** its anchor path is `src/a.py`

#### Scenario: Escaping path
- **WHEN** a thread is created on `../outside.txt` of the working tree
- **THEN** the creation fails and nothing outside the repository is read or written

### Requirement: Review deletion by Claude
Author `claude` SHALL delete a review only when none of its threads holds a message from another author; otherwise it SHALL be told to close the review instead. This applies to the MCP tool and to `lreview delete` (which acts as `claude` unless `--as user` is given).

#### Scenario: Review with user comments
- **WHEN** `claude` deletes a review where the user replied to a thread
- **THEN** the deletion is refused and the review is kept
