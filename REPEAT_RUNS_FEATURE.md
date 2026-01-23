# Recurring/Repeat Runs Feature

## Overview
Added the ability to schedule recurring runs that automatically repeat at specified intervals after completion.

## Features
- **Repeat Options**: Users can configure runs to repeat every X minutes, hours, days, or weeks
- **Validation**: Repeat value is clamped to a minimum of 1 in the UI
- **Automatic Scheduling**: When a run completes (success or error), a new run is automatically scheduled based on the repeat settings (aborted runs do not repeat)
- **Visual Indicators**: Repeating runs are marked with a 🔄 icon in the runs list
- **Detailed Logging**: The system logs when the next run is scheduled

## Implementation Details

### Database Changes (db.js)
Added three new columns to the `runs` table:
- `repeat_enabled` (INTEGER, default 0): Flag to enable/disable repeat
- `repeat_value` (INTEGER, default 0): The interval value (e.g., 1, 2, 3)
- `repeat_unit` (TEXT, default 'hours'): The time unit ('minutes', 'hours', 'days', or 'weeks')

### UI Changes (public/index.html & public/app.js)
1. **Schedule Run Modal**: 
   - Added "Repeat this run" checkbox (only visible when scheduling for later)
   - Added repeat configuration inputs:
     - Number input for interval value (minimum: 1)
     - Dropdown for time unit selection (hours/days/weeks)
   - Inputs are only visible when repeat is enabled

2. **Runs List**:
   - Scheduled time column now shows a 🔄 icon for repeating runs
   - Hovering over the icon displays the repeat interval (e.g., "Repeats every 2 days")

### API Changes (routes/runs.js)
1. **POST /api/runs**: 
   - Now accepts `repeat_enabled`, `repeat_value`, and `repeat_unit` parameters
   - Stores repeat configuration in the database

2. **GET /api/runs**: 
   - Returns repeat configuration fields for all runs
   - Frontend uses this data to display repeat indicators

### Scheduler Changes (scheduler.js)
1. **notifyRunCompletion()**: 
  - Extended to check if a completed run should repeat
  - Calls `scheduleRepeatRun()` for finished or error runs with repeat enabled

2. **scheduleRepeatRun()** (new function):
   - Calculates the next scheduled time based on:
     - Original scheduled time (not completion time)
     - Repeat value and unit
   - Creates a new scheduled run with the same repeat settings
   - Logs the scheduling information to both console and the completed run's log file
   - Format: `[Repeat] Run #X completed. Next run scheduled for [date/time] (Run #Y)`

## How It Works

1. **User schedules a run**:
   - User selects "Schedule for later" and sets a date/time
   - User enables "Repeat this run" and configures interval (e.g., "every 2 days")
   - System creates a scheduled run with repeat settings

2. **Run completes successfully**:
   - Scheduler marks the run as 'finished'
   - `notifyRunCompletion()` is called with status 'finished'
   - Function checks if `repeat_enabled === 1`
   - If yes, calculates next run time: `scheduled_time + (repeat_value * unit_in_seconds)` (fallback to `start_datetime`/`now` if missing)

3. **Next run is scheduled**:
   - A new run is created in the database with:
     - Same job_id
     - New scheduled_time (calculated above)
     - Same repeat settings (repeat_enabled, repeat_value, repeat_unit)
     - Status: 'scheduled'
   - Log message written to both console and completed run's log file
   - New run will execute at its scheduled time

4. **Cycle continues**:
   - When the new run completes, the process repeats
   - Each completed run spawns the next one
   - Chain continues indefinitely until a run is manually deleted or fails

## Example Usage

**Schedule a job to run every 6 hours:**
1. Click "Add Run" button
2. Select your job
3. Check "Schedule for later"
4. Set the initial date/time
5. Check "Repeat this run"
6. Enter "6" in the value field
7. Select "hour(s)" from dropdown
8. Click "Ok"

**Result:**
- First run executes at scheduled time
- Upon completion, logs: "[Repeat] Run #123 completed. Next run scheduled for 2026-01-15 06:00:00 (Run #124)"
- Run #124 automatically executes 6 hours after Run #123's scheduled time
- Process continues for every subsequent run

## Time Calculation
Important: The next run time is calculated based on the **scheduled time** of the current run, not its completion time. This ensures consistent intervals even if runs take varying amounts of time to complete.

Example:
- Run #1 scheduled: 12:00
- Run #1 completes: 12:05
- Repeat interval: 1 hour
- Run #2 scheduled: 13:00 (12:00 + 1 hour, NOT 13:05)

## Stopping Recurring Runs
To stop a recurring run chain:
1. Locate the next scheduled run in the runs list (it will have the 🔄 icon)
2. Click the trash icon to delete the scheduled run
3. No future runs will be created

Note: Deleting a completed run does not affect the next scheduled run.

## Limitations
- Repeat only triggers on 'finished' status (not 'error' or 'aborted')
- Minimum repeat value is 1
- Repeat configuration cannot be modified after run creation (must delete and recreate)
- All repeated runs use the same repeat settings as the original

## Files Modified
1. `db.js` - Database schema updates
2. `public/index.html` - UI elements for repeat configuration
3. `public/app.js` - Frontend logic and display
4. `routes/runs.js` - API endpoint updates
5. `scheduler.js` - Repeat scheduling logic
