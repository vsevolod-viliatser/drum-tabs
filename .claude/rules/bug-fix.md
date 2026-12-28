# Bug fixes

1. **Red.** Write a test that fails for the same reason as the bug. Run it and read the failure: a wrong import or
   a typo in the test is not the bug. Keep the output.
2. **Fix** the cause, not the symptom, and nothing else.
3. **Green.** The new test passes, then all checks from [workflow.md](workflow.md) pass.
4. The test stays in the repo. The pull request shows both runs, before and after.

If the test passes before the fix, it does not catch the bug: change the test, or the bug is somewhere else.

If the bug cannot be unit-tested (browser behaviour, the ML models, a live broker), the pull request says why and
how the fix was verified: the exact steps and what was seen before and after.
