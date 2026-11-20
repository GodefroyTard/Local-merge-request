## ADDED Requirements

### Requirement: Ownership of severity and thread deletion
Author `user` SHALL be able to change any thread's severity and delete any thread. Author `claude` SHALL change the severity only of threads whose first message it wrote, and SHALL delete a thread only when every message of the thread is its own.

#### Scenario: Claude changes the severity of a user thread
- **WHEN** `claude` sets the severity of a thread started by `user`
- **THEN** the change is refused and the thread is unchanged

#### Scenario: Claude deletes its own thread
- **WHEN** `claude` deletes a thread containing only `claude` messages
- **THEN** the thread is removed from storage
