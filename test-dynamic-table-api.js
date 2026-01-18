// Simple test script for Dynamic Table CRUD API
// Run with: node test-dynamic-table-api.js

const http = require('http');

const API_URL = 'http://localhost:3000/api/dynamic-tables/api/query';

function makeRequest(data) {
  return new Promise((resolve, reject) => {
    const jsonData = JSON.stringify(data);
    
    const options = {
      hostname: 'localhost',
      port: 3000,
      path: '/api/dynamic-tables/api/query',
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Content-Length': jsonData.length
      }
    };
    
    const req = http.request(options, (res) => {
      let responseData = '';
      
      res.on('data', (chunk) => {
        responseData += chunk;
      });
      
      res.on('end', () => {
        try {
          const result = JSON.parse(responseData);
          resolve(result);
        } catch (err) {
          reject(new Error(`Failed to parse response: ${responseData}`));
        }
      });
    });
    
    req.on('error', (err) => {
      reject(err);
    });
    
    req.write(jsonData);
    req.end();
  });
}

async function runTests() {
  console.log('=== Dynamic Table CRUD API Tests ===\n');
  
  // Test 1: SELECT all from a table
  console.log('Test 1: SELECT all from demo_products');
  try {
    const result1 = await makeRequest({
      operation: 'select',
      table: 'demo_products',
      limit: 5
    });
    console.log('✓ Success:', result1);
    console.log(`  Found ${result1.rowCount} rows\n`);
  } catch (err) {
    console.log('✗ Error:', err.message, '\n');
  }
  
  // Test 2: SELECT with WHERE clause
  console.log('Test 2: SELECT with WHERE clause');
  try {
    const result2 = await makeRequest({
      operation: 'select',
      table: 'demo_products',
      columns: ['name', 'price', 'category'],
      where: {
        conditions: [
          { column: 'category', operator: '=', value: 'Electronics' }
        ]
      }
    });
    console.log('✓ Success:', result2);
    console.log(`  Found ${result2.rowCount} electronics\n`);
  } catch (err) {
    console.log('✗ Error:', err.message, '\n');
  }
  
  // Test 3: INSERT a new row
  console.log('Test 3: INSERT new product');
  try {
    const result3 = await makeRequest({
      operation: 'insert',
      table: 'demo_products',
      values: {
        name: 'Test Product',
        price: 99.99,
        category: 'Test',
        in_stock: 1,
        created_date: Math.floor(Date.now() / 1000)
      }
    });
    console.log('✓ Success:', result3);
    console.log(`  Inserted row with ID: ${result3.insertId}\n`);
  } catch (err) {
    console.log('✗ Error:', err.message, '\n');
  }
  
  // Test 4: UPDATE a row
  console.log('Test 4: UPDATE product price');
  try {
    const result4 = await makeRequest({
      operation: 'update',
      table: 'demo_products',
      values: {
        price: 79.99
      },
      where: {
        conditions: [
          { column: 'name', operator: '=', value: 'Test Product' }
        ]
      }
    });
    console.log('✓ Success:', result4);
    console.log(`  Updated ${result4.changes} rows\n`);
  } catch (err) {
    console.log('✗ Error:', err.message, '\n');
  }
  
  // Test 5: DELETE a row
  console.log('Test 5: DELETE test product');
  try {
    const result5 = await makeRequest({
      operation: 'delete',
      table: 'demo_products',
      where: {
        conditions: [
          { column: 'name', operator: '=', value: 'Test Product' }
        ]
      }
    });
    console.log('✓ Success:', result5);
    console.log(`  Deleted ${result5.changes} rows\n`);
  } catch (err) {
    console.log('✗ Error:', err.message, '\n');
  }
  
  // Test 6: SELECT with multiple WHERE conditions
  console.log('Test 6: SELECT with multiple WHERE conditions');
  try {
    const result6 = await makeRequest({
      operation: 'select',
      table: 'demo_products',
      columns: ['name', 'price'],
      where: {
        conditions: [
          { column: 'price', operator: '>=', value: 50 },
          { column: 'price', operator: '<=', value: 500 }
        ],
        logic: 'AND'
      },
      orderBy: [
        { column: 'price', direction: 'ASC' }
      ]
    });
    console.log('✓ Success:', result6);
    console.log(`  Found ${result6.rowCount} products in price range\n`);
  } catch (err) {
    console.log('✗ Error:', err.message, '\n');
  }
  
  // Test 7: SELECT with GROUP BY
  console.log('Test 7: SELECT with GROUP BY');
  try {
    const result7 = await makeRequest({
      operation: 'select',
      table: 'demo_products',
      columns: ['category', 'COUNT(*) as count'],
      groupBy: ['category']
    });
    console.log('✓ Success:', result7);
    console.log(`  Found ${result7.rowCount} categories\n`);
  } catch (err) {
    console.log('✗ Error:', err.message, '\n');
  }
  
  console.log('=== Tests Complete ===');
}

// Check if server is running
console.log('Checking if server is running on port 3000...\n');
runTests().catch(err => {
  console.error('Test failed:', err);
  process.exit(1);
});
