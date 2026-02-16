# Excel Import Feature

## Overview
The Excel Import feature allows administrators to upload Excel files (.xlsx, .xls, .csv) and automatically create SQLite tables from the data. This provides a quick way to import structured data into the system without writing SQL or manual data entry.

## Features

### Layouts Management
- **Layouts Table**: Central registry tracking all dynamically created tables
- **CRUD Operations**: Create, read, update, and delete layouts
- **Metadata Tracking**: Name, description, table name, column configuration, timestamps, and modifier
- **Admin-Only Access**: All layout operations require administrator privileges

### Excel Upload Flow
1. **File Selection**: Drag-and-drop or browse for Excel files (max 10MB)
2. **Data Parsing**: Automatic extraction of headers, rows, and data types
3. **Preview & Configure**: Review detected schema and adjust column types
4. **Table Creation**: Generate SQLite table with confirmed schema
5. **Data Import**: Insert all rows from Excel into the new table

### Row-Level Operations
- **Add Row**: Create new records with form-based input
- **Edit Row**: Modify existing records with pre-filled form
- **Delete Row**: Remove individual records with confirmation
- **Search**: Filter table rows in real-time
- **Pagination**: Navigate large datasets efficiently

### Type Inference
The system uses a conservative algorithm to detect column data types:

- **INTEGER**: All non-null values are valid integers
- **REAL**: All non-null values are valid numbers (integers or decimals)
- **TEXT**: Default type if any value doesn't fit INTEGER or REAL

You can manually adjust detected types in the preview modal before creating the table.

### Formula Handling
- **Computed Values**: Only the calculated result is imported
- **Formulas**: Excel formulas themselves are not stored
- **Errors**: Formula errors (e.g., #DIV/0!, #N/A) are stored as NULL

## User Interface

### Layouts Menu
- **Location**: Main navigation menu (visible to admins only)
- **Icon**: 4-square grid icon
- **Page**: Shows all layouts in a paginated data grid

### Layouts Grid
- **Columns**: ID, Name, Description, Table Name, Created, Modified
- **Actions**:
  - **+ Button**: Opens Excel upload modal
  - **Edit Button**: Opens dynamic table view
  - **Delete Button**: Removes table and layout record

### Upload Modal
- **Name**: Required layout name
- **Description**: Optional description
- **File Picker**: Browse or drag-and-drop Excel files
- **Validation**: File size (max 10MB) and type (.xlsx, .xls, .csv)
- **Preview Button**: Parses file and opens preview modal

### Preview Modal
- **Schema Table**: Shows detected columns, types, and sample data
- **Rename Columns**: Click on a column name to edit it directly in the preview table before creating the table
- **Delete Columns**: Remove unwanted columns using the delete button in the preview table (with confirmation modal)
- **Type Selection**: Dropdown to change column types (TEXT, INTEGER, REAL)
- **Sample Data**: First 3 non-null values from each column
- **Create Button**: Confirms schema and creates table

### Dynamic Table View
- **Header**: Layout name with "+" button and "back to layouts" link
- **Grid**: Paginated view of all table data with horizontal scrolling
- **Columns**: Dynamic based on Excel headers
- **Actions Column**: Edit and Delete buttons for each row (sticky on right)
- **Pagination**: Standard navigation controls with compact design
- **Search**: Filter rows by any column value
- **Row Operations**:
  - **+ Button**: Opens Add Row modal
  - **Edit Icon**: Opens Edit Row modal for selected row
  - **Delete Icon**: Opens Delete confirmation for selected row

### Row Edit Modal
- **Title**: "Edit Row" (dark blue) or "Add Row" (dark green)
- **Form Fields**: Auto-generated inputs for all columns
- **Scrollable Area**: Vertical scroll for tables with many columns
- **ID Field**: Read-only, shows existing value or "Auto-generated"
- **OK Button**: Saves changes and reloads table
- **Cancel Button**: Closes modal without saving

### Row Delete Modal
- **Row Info**: Shows first two column values (e.g., "1 | username")
- **Confirmation**: Requires user confirmation before deletion
- **Permanent**: Deleted rows cannot be recovered

## API Endpoints

### Layouts CRUD
```
GET    /api/layouts              # List layouts (paginated)
GET    /api/layouts?all=true     # List all layouts (no pagination)
POST   /api/layouts              # Create layout record
PUT    /api/layouts/:id          # Update layout name/description
DELETE /api/layouts/:id          # Drop table and delete layout
```

### Dynamic Tables
```
POST   /api/dynamic-tables/upload                # Upload and parse Excel file
POST   /api/dynamic-tables/create-table          # Create table with schema
GET    /api/dynamic-tables/:tableName            # Get table data (paginated)
POST   /api/dynamic-tables/:tableName/rows       # Add new row to table
PUT    /api/dynamic-tables/:tableName            # Update existing row
DELETE /api/dynamic-tables/:tableName/:id        # Delete row by ID
```

## Database Schema

### Layouts Table
```sql
CREATE TABLE layouts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL UNIQUE,
  description TEXT,
  table_name TEXT NOT NULL UNIQUE,
  column_config TEXT,
  created_date INTEGER NOT NULL,
  modified_date INTEGER NOT NULL,
  modified_by INTEGER
);
```

### Dynamic Tables
Each uploaded Excel file creates a new table with:
- Column names from Excel headers
- Column types (TEXT, INTEGER, or REAL)
- All data rows from the Excel file

## Security Measures

### Access Control
- All layout operations require admin privileges
- Non-admin users cannot see Layouts menu
- Unauthorized requests show "Restricted Area" modal

### SQL Injection Prevention
- `sanitizeName()` function replaces special characters
- Only alphanumeric and underscore characters allowed in table/column names
- All identifiers are properly escaped in queries

### File Upload Security
- 10MB file size limit
- File type validation (.xlsx, .xls, .csv only)
- Temporary files stored in `/uploads` directory
- Files deleted after successful parsing

## Implementation Details

### Backend Files
- **routes/layouts.js**: CRUD operations for layouts metadata
- **routes/dynamic-tables.js**: Excel upload, parsing, and table creation
- **server.js**: Route registration for new endpoints

### Frontend Files
- **public/index.html**: SPA shell with placeholders (`data-component`)
- **public/components/layouts/view.html**: Layouts page + upload/preview/delete modals
- **public/components/dynamic-table/view.html**: Dynamic table page + row modals
- **public/app.js**: JavaScript functions for layouts management and component loader
- **public/styles.css**: Existing styles (no changes needed)

### Dependencies
- **xlsx**: Excel file parsing and data extraction
- **multer**: Multipart form data handling for file uploads
- **better-sqlite3**: SQLite database operations

## Usage Example

1. **Login as Admin**: Access the application with admin credentials
2. **Navigate to Layouts**: Click the Layouts menu item (grid icon)
3. **Upload Excel File**:
   - Click the + button
   - Enter a layout name (e.g., "Customer Data")
   - Add optional description
   - Drag Excel file or click Browse Files
   - Click Preview
4. **Review Schema**:
   - Check detected column types
   - Adjust any incorrect types using dropdowns
   - Review sample data
   - Click Create Table
5. **View Data**:
   - Layout appears in the grid
   - Click Edit button to view table data
   - Use pagination to navigate through rows
6. **Delete Layout** (if needed):
   - Click Delete button
   - Confirm deletion in modal
   - Table and all data are permanently removed

## Limitations & Notes

- **Max File Size**: 10MB per upload
- **Supported Formats**: .xlsx, .xls, .csv only
- **Type Detection**: Conservative (defaults to TEXT when uncertain)
- **Formulas**: Only computed values are imported
- **Errors**: Formula errors stored as NULL
- **Unique Names**: Layout names and table names must be unique
- **No Edit**: Once created, table schema cannot be modified (delete and recreate). However, you can rename or delete columns in the preview modal before finalizing the table.
- **Admin Only**: All features restricted to administrators

## Future Enhancements

Possible improvements for future versions:

1. **Column Management**: Add/remove/rename columns in existing tables
2. **Data Export**: Export table data back to Excel
3. **Data Validation**: Add constraints and validation rules
4. **Relationships**: Define foreign key relationships between tables
5. **Bulk Operations**: Update/delete multiple rows at once
6. **Search & Filter**: Advanced filtering within dynamic tables
7. **Charts & Analytics**: Visualize data from dynamic tables
8. **Import History**: Track changes and versions of uploaded files
9. **Template Library**: Save and reuse common table structures
10. **API Integration**: Allow dynamic tables to be used in jobs/tasks

## Troubleshooting

### Upload Fails
- Check file size (must be ≤ 10MB)
- Verify file format (.xlsx, .xls, .csv)
- Ensure file is not corrupted
- Check server logs for detailed errors

### Type Detection Issues
- Manually adjust types in preview modal
- Ensure consistent data types within columns
- Use TEXT for mixed-type columns

### Table Creation Fails
- Check for duplicate layout/table names
- Ensure all required fields are filled
- Verify column names don't contain special characters
- Review server logs for SQL errors

### Data Not Showing
- Check pagination controls
- Verify data was actually imported (check SQLite directly)
- Ensure proper access permissions
- Clear browser cache if UI is stale

## Support

For issues or questions:
1. Check server logs in `/logs` directory
2. Review browser console for JavaScript errors
3. Verify database state using SQLite tools
4. Contact system administrator
