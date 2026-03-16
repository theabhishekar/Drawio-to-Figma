// Draw.io SVG Importer Plugin
// This plugin allows users to import SVG files and convert them into editable Figma layers.
// Currently supports SVG format with plans to expand to Draw.io XML format.

// This file holds the main code for plugins. Code in this file has access to
// the *figma document* via the figma global object.
// You can access browser APIs in the <script> tag inside "ui.html" which has a
// full browser environment (See https://www.figma.com/plugin-docs/how-plugins-run).

// Show the HTML page in "ui.html" with appropriate size
figma.showUI(__html__, {
  width: 400,
  height: 500,
  title: 'Draw.io SVG Importer'
});

// Handle different message types from the UI
figma.ui.onmessage = async (msg: { type: string; svgContent?: string; fileName?: string; fileContent?: string }) => {
  console.log('Received message:', msg.type);

  try {
    if (msg.type === 'import-svg') {
      console.log('Starting SVG import process...');
      await importSVGToFigma(msg.svgContent!, msg.fileName!);
    } else if (msg.type === 'import-drawio') {
      console.log('Starting Draw.io XML import process...');
      await importDrawioToFigma(msg.fileContent!, msg.fileName!);
    } else if (msg.type === 'cancel' || msg.type === 'close') {
      console.log('Plugin closing...');
      figma.closePlugin();
    }
  } catch (error) {
    console.error('Plugin error:', error);

    const errorMessage = error instanceof Error ? error.message : 'An unknown error occurred during import';

    figma.ui.postMessage({
      type: 'import-error',
      error: errorMessage
    });
  }
};

/**
 * Import SVG content and convert it to editable Figma nodes
 */
async function importSVGToFigma(svgContent: string, fileName: string): Promise<void> {
  try {
    console.log('Starting SVG import for:', fileName);
    console.log('SVG content length:', svgContent.length);
    console.log('SVG content preview:', svgContent.substring(0, 200) + '...');

    // Validate and clean SVG content
    if (!svgContent || svgContent.trim().length === 0) {
      throw new Error('Empty SVG content');
    }

    // Clean and prepare SVG content for Figma
    const cleanedSVG = cleanSVGContent(svgContent);
    console.log('Cleaned SVG preview (first 200):', cleanedSVG.substring(0, 200));
    // Log the style block if present to diagnose fill color format
    const styleMatch = cleanedSVG.match(/<style[^>]*>([\s\S]{1,800})/i);
    if (styleMatch) {
      console.log('SVG <style> block (first 800 chars):', styleMatch[1]);
    } else {
      console.log('No <style> block found in cleaned SVG');
    }
    // Log first shape element to check fill attribute format
    const firstShape = cleanedSVG.match(/<(rect|ellipse|path|polygon|circle)[^>]{0,400}>/i);
    if (firstShape) {
      console.log('First shape element (BEFORE clean check):', firstShape[0]);
    }

    // Also verify light-dark() was replaced - log the cleaned first shape
    const cleanedFirst = cleanedSVG.match(/style="[^"]{0,300}"/i);
    if (cleanedFirst) {
      console.log('First style= attr AFTER cleaning:', cleanedFirst[0]);
    }

    // Final validation
    if (!cleanedSVG.includes('<svg')) {
      throw new Error('No SVG element found in file content');
    }

    // Create a frame to contain the imported content
    const frame = figma.createFrame();
    frame.name = `Imported: ${fileName.replace('.svg', '')}`;

    // Try to parse SVG dimensions for frame sizing
    const dimensionMatch = cleanedSVG.match(/(?:width|viewBox)=["']([^"']+)["']/g);
    let frameWidth = 400; // default width
    let frameHeight = 300; // default height

    if (dimensionMatch) {
      const viewBoxMatch = cleanedSVG.match(/viewBox=["']([^"']+)["']/);
      if (viewBoxMatch) {
        const viewBox = viewBoxMatch[1].split(/\s+/);
        if (viewBox.length === 4) {
          frameWidth = parseFloat(viewBox[2]) || frameWidth;
          frameHeight = parseFloat(viewBox[3]) || frameHeight;
        }
      } else {
        const widthMatch = cleanedSVG.match(/width=["']([^"']+)["']/);
        const heightMatch = cleanedSVG.match(/height=["']([^"']+)["']/);

        if (widthMatch) {
          const width = parseFloat(widthMatch[1]);
          if (!isNaN(width)) frameWidth = width;
        }
        if (heightMatch) {
          const height = parseFloat(heightMatch[1]);
          if (!isNaN(height)) frameHeight = height;
        }
      }
    }

    console.log('Detected dimensions:', { frameWidth, frameHeight });

    // Create node from SVG using Figma's built-in method
    console.log('Creating SVG node...');
    const svgNode = figma.createNodeFromSvg(cleanedSVG);

    // Extract children directly to the page instead of wrapping in a new frame
    const newNodes: SceneNode[] = [];
    if (svgNode.type === 'FRAME' && svgNode.children.length > 0) {
      for (const child of [...svgNode.children]) {
        figma.currentPage.appendChild(child);
        const viewport = figma.viewport.center;
        child.x += viewport.x - svgNode.width / 2;
        child.y += viewport.y - svgNode.height / 2;
        newNodes.push(child);
      }
      svgNode.remove();
    } else {
      figma.currentPage.appendChild(svgNode);
      const viewport = figma.viewport.center;
      svgNode.x = viewport.x - svgNode.width / 2;
      svgNode.y = viewport.y - svgNode.height / 2;
      newNodes.push(svgNode);
    }

    // Select the imported content
    figma.currentPage.selection = newNodes;

    // Zoom to fit the imported content
    figma.viewport.scrollAndZoomIntoView(newNodes);

    // Notify UI of successful import
    figma.ui.postMessage({ type: 'import-complete' });

    console.log(`Successfully imported SVG: ${fileName}`);

  } catch (error) {
    console.error('SVG import error details:', {
      fileName,
      error: error instanceof Error ? error.message : 'Unknown error',
      stack: error instanceof Error ? error.stack : undefined
    });

    // Provide more specific error messages
    let userMessage = 'Unknown error occurred';
    if (error instanceof Error) {
      if (error.message.includes('No SVG content found')) {
        userMessage = 'File does not contain valid SVG content. Please ensure you\'re uploading a proper SVG file.';
      } else if (error.message.includes('Incomplete SVG content')) {
        userMessage = 'SVG file appears to be corrupted or incomplete.';
      } else if (error.message.includes('Empty SVG content')) {
        userMessage = 'File appears to be empty or unreadable.';
      } else {
        userMessage = error.message;
      }
    }

    throw new Error(userMessage);
  }
}

/** * Clean and prepare SVG content for Figma import
 */
function cleanSVGContent(svgContent: string): string {
  let cleaned = svgContent.trim();

  // Remove XML declaration if present
  cleaned = cleaned.replace(/<\?xml[^>]*\?>/gi, '');

  // Remove DOCTYPE declaration if present
  cleaned = cleaned.replace(/<!DOCTYPE[^>]*>/gi, '');

  // Remove comments
  cleaned = cleaned.replace(/<!--[\s\S]*?-->/g, '');

  // Remove any leading whitespace
  cleaned = cleaned.trim();

  // If no SVG tag found, this might be a Draw.io file with embedded SVG
  if (!cleaned.includes('<svg')) {
    // Try to extract SVG from Draw.io format
    const svgMatch = cleaned.match(/<svg[\s\S]*?<\/svg>/i);
    if (svgMatch) {
      cleaned = svgMatch[0];
    } else {
      throw new Error('No SVG content found in file');
    }
  }

  // Ensure we have a complete SVG
  if (!cleaned.includes('</svg>')) {
    throw new Error('Incomplete SVG content - missing closing tag');
  }

  // -----------------------------------------------------------------------
  // FIX: Neutralize Draw.io dark-mode CSS without removing light-mode fills.
  //
  // Draw.io SVGs use CSS classes like `.st0 { fill: #dae8fc }` in <style>
  // blocks AND also embed `@media (prefers-color-scheme: dark) { ... }` rules
  // that override fills to black when Figma detects dark mode.
  //
  // WRONG approach: remove the entire <style> block
  //   → This deletes the CSS class fill definitions → shapes go black
  //
  // CORRECT approach: replace the @media condition with a never-matching one,
  // leaving all light-mode CSS class fills intact.
  // -----------------------------------------------------------------------

  // 1. Replace `@media (prefers-color-scheme: dark)` with `@media not all`
  //    `not all` never matches any device, so dark-mode overrides are disabled.
  cleaned = cleaned.replace(/(@media\s*)\(\s*prefers-color-scheme\s*:\s*dark\s*\)/gi, '$1not all');

  // 2. THE ROOT CAUSE FIX:
  //    Draw.io SVG shapes export with BOTH:
  //      fill="#ffffff"   (correct SVG presentation attribute)
  //      style="fill: light-dark(#ffffff, var(--ge-dark-color, #121212))"  (dark-mode CSS)
  //    In CSS, style= always wins over SVG attributes.
  //    Figma can't resolve light-dark() so falls back to black.
  //
  //    Fix: Strip the style= attribute from all SVG shape elements.
  //    The correct hex fill= and stroke= SVG attributes are already present
  //    and will be used by Figma once the overriding style= is removed.
  cleaned = cleaned.replace(
    /(<(?:rect|path|ellipse|circle|polygon|polyline|line|g)\b[^>]*?)\s+style="[^"]*"/gi,
    '$1'
  );

  // 3. Remove color-scheme from the root <svg> style attribute
  cleaned = cleaned.replace(/color-scheme\s*:[^;'"]+[;]?/gi, '');

  // 4. Remove background: transparent from root <svg> style
  cleaned = cleaned.replace(/background(?:-color)?\s*:\s*transparent\s*;?/gi, '');

  // 6. Clean up any empty style="" attributes remaining on the <svg> tag
  cleaned = cleaned.replace(/(<svg[^>]*?)\sstyle="\s*"/g, '$1');

  // 7. Remove fill="none" from the root <svg> tag only.
  //    In Figma/FigJam, fill=none on the root SVG propagates to all children.
  cleaned = cleaned.replace(/(<svg\b[^>]*?)\sfill="none"/i, '$1');

  // 8. Replace fill="currentColor" with fill="none" as a transparent fallback
  cleaned = cleaned.replace(/fill="currentColor"/gi, 'fill="none"');

  // 9. Replace stroke="currentColor" with a neutral dark stroke
  cleaned = cleaned.replace(/stroke="currentColor"/gi, 'stroke="#444444"');

  return cleaned;
}

/**
 * Import Draw.io XML content and convert to individual editable Figma nodes
 */
async function importDrawioToFigma(fileContent: string, fileName: string): Promise<void> {
  try {
    console.log('=== DRAW.IO IMPORT START ===');
    console.log('Parsing Draw.io file:', fileName);
    console.log('File content length:', fileContent.length);
    console.log('File content preview (first 500 chars):', fileContent.substring(0, 500));
    console.log('File content search: mxfile =', fileContent.includes('<mxfile'));
    console.log('File content search: mxGraphModel =', fileContent.includes('<mxGraphModel'));
    console.log('File content search: mxCell =', fileContent.includes('mxCell'));

    // Parse the Draw.io XML structure
    const drawioData = parseDrawioXML(fileContent, fileName);
    console.log('Parsed Draw.io data:', drawioData);
    console.log('Number of cells found:', drawioData.cells.length);

    if (!drawioData.cells || drawioData.cells.length === 0) {
      console.warn('No cells found, attempting fallback to SVG import...');
      // Fallback to SVG import if no Draw.io elements found
      await importSVGToFigma(fileContent, fileName);
      return;
    }

    // Build map for parent lookups to resolve absolute coordinates
    const cellMap = new Map<string, DrawioCell>();
    drawioData.cells.forEach(cell => cellMap.set(cell.id, cell));

    // Resolve absolute coordinates recursively to prevent double-counting
    // We compute ALL absolute coordinates FIRST to prevent reading mutated values during traversal
    const absoluteGeometries = new Map<string, { x: number, y: number }>();

    function computeAbsoluteGeometry(cellId: string): { x: number, y: number } {
      if (absoluteGeometries.has(cellId)) {
        return absoluteGeometries.get(cellId)!;
      }
      const cell = cellMap.get(cellId);
      if (!cell || !cell.geometry) {
        return { x: 0, y: 0 };
      }

      let absX = cell.geometry.x; // Read pristine, unmutated relative coordinate
      let absY = cell.geometry.y;

      if (cell.parent && cell.parent !== '0' && cell.parent !== '1') {
        const parentAbs = computeAbsoluteGeometry(cell.parent);
        absX += parentAbs.x;
        absY += parentAbs.y;
      }

      const result = { x: absX, y: absY };
      absoluteGeometries.set(cellId, result);
      return result;
    }

    // Pass 1: Pre-compute absolute geometries for all cells
    drawioData.cells.forEach(cell => {
      if (cell.geometry) {
        computeAbsoluteGeometry(cell.id);
      }
    });

    // Pass 2: Apply absolute coordinates safely
    drawioData.cells.forEach(cell => {
      if (cell.geometry) {
        const abs = absoluteGeometries.get(cell.id);
        if (abs) {
          cell.geometry.x = abs.x;
          cell.geometry.y = abs.y;
        }
      }

      // Waypoints (sourcePoint/targetPoint) don't have their own geometry entries,
      // but they are relative to their parent cell.
      if (cell.parent && cell.parent !== '0' && cell.parent !== '1') {
        const parentAbs = absoluteGeometries.get(cell.parent);
        if (parentAbs) {
          if (cell.sourcePoint) {
            cell.sourcePoint.x += parentAbs.x;
            cell.sourcePoint.y += parentAbs.y;
          }
          if (cell.targetPoint) {
            cell.targetPoint.x += parentAbs.x;
            cell.targetPoint.y += parentAbs.y;
          }
        }
      }
    });

    // Calculate diagram bounds with better defaults using the absolute geometries
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    let hasGeometry = false;

    drawioData.cells.forEach(cell => {
      if (cell.geometry && cell.geometry.width > 0 && cell.geometry.height > 0) {
        minX = Math.min(minX, cell.geometry.x);
        minY = Math.min(minY, cell.geometry.y);
        maxX = Math.max(maxX, cell.geometry.x + cell.geometry.width);
        maxY = Math.max(maxY, cell.geometry.y + cell.geometry.height);
        hasGeometry = true;
      }
    });

    // Use defaults if no geometry found
    if (!hasGeometry) {
      minX = 0; minY = 0; maxX = 800; maxY = 600;
    }

    const frameWidth = Math.max(1000, maxX - minX + 100); // Reduced padding
    const frameHeight = Math.max(700, maxY - minY + 100);

    console.log(`Diagram bounds: minX=${minX}, minY=${minY}, maxX=${maxX}, maxY=${maxY}`);
    console.log(`Estimated size: ${frameWidth} x ${frameHeight}`);

    // Track all newly created nodes to select them at the end
    const createdNodes: SceneNode[] = [];

    // Convert each cell to Figma nodes
    let createdCount = 0;
    const nodeMap = new Map<string, SceneNode>(); // Track created nodes by cell ID
    const edgeLabelMap = new Map<string, string>(); // Map edge ID to label text

    // Build edge label map first
    for (const cell of drawioData.cells) {
      if (cell.isEdgeLabel && cell.parent && cell.value) {
        edgeLabelMap.set(cell.parent, cell.value);
        console.log(`Found edge label for ${cell.parent}: "${cell.value}"`);
      }
    }

    // Compute a single viewport-centered offset.
    // All nodes are created at (geometry.x - minX + canvasOriginX, geometry.y - minY + canvasOriginY)
    // so the whole diagram is placed with its top-left at the current Figma viewport center.
    const viewport = figma.viewport.center;
    const canvasOriginX = viewport.x - frameWidth / 2;
    const canvasOriginY = viewport.y - frameHeight / 2;

    // The offset passed to createFigmaNodeFromCell will be the raw Draw.io minX/minY
    // MINUS the canvas origin, so the function's formula (geo.x - offsetX) yields the correct absolute position.
    const nodeOffsetX = minX - canvasOriginX;
    const nodeOffsetY = minY - canvasOriginY;

    // First pass: Create all shape and text nodes (skip edge labels)
    for (const cell of drawioData.cells) {
      if (cell.isEdgeLabel) {
        // Skip - will be added with parent edge
        continue;
      }

      if (cell.geometry && (cell.geometry.width > 0 || cell.geometry.height > 0)) {
        console.log(`Processing cell ${cell.id}: ${cell.value} - ${cell.geometry.width}x${cell.geometry.height} at (${cell.geometry.x}, ${cell.geometry.y})`);
        const node = await createFigmaNodeFromCell(cell, figma.currentPage, nodeOffsetX, nodeOffsetY);
        if (node) {
          nodeMap.set(cell.id, node);
          createdNodes.push(node);
          createdCount++;
        }
      } else if (cell.value && cell.value.trim() && !cell.isEdge) {
        console.log(`Creating text-only node for: ${cell.value}`);
        const absX = cell.geometry ? cell.geometry.x : 0;
        const absY = cell.geometry ? cell.geometry.y : 0;
        const textNode = await createTextNode({ ...cell, geometry: { x: absX, y: absY, width: 100, height: 30 } }, figma.currentPage, nodeOffsetX, nodeOffsetY);
        if (textNode) {
          nodeMap.set(cell.id, textNode);
          createdNodes.push(textNode);
          createdCount++;
        }
      } else if (cell.isEdge || cell.source || cell.target || cell.sourcePoint || cell.targetPoint) {
        console.log(`Edge cell ${cell.id} - will be processed in second pass`);
      } else {
        console.log(`Skipping cell ${cell.id}: no geometry, no text, and no connections`);
      }
    }

    // The connector offset reuses nodeOffsetX/Y but does NOT add canvasOrigin again (nodes already moved).
    // For point-based connectors, we subtract minX and add canvasOrigin to get same coordinate system.
    const connectorOffsetX = nodeOffsetX;
    const connectorOffsetY = nodeOffsetY;

    // Second pass: Create connectors/edges with their labels
    for (const cell of drawioData.cells) {
      const hasSource = (cell.source && nodeMap.has(cell.source)) || cell.sourcePoint;
      const hasTarget = (cell.target && nodeMap.has(cell.target)) || cell.targetPoint;

      if ((cell.isEdge || (hasSource && hasTarget)) && !cell.isEdgeLabel) {
        const sourceNode = cell.source ? nodeMap.get(cell.source) : undefined;
        const targetNode = cell.target ? nodeMap.get(cell.target) : undefined;

        if (!sourceNode && !cell.sourcePoint && !targetNode && !cell.targetPoint) {
          continue;
        }

        const edgeLabel = edgeLabelMap.get(cell.id) || cell.value || '';
        console.log(`Creating connector with label: "${edgeLabel}"`);
        const connection = await createConnector(
          cell,
          sourceNode,
          targetNode,
          cell.sourcePoint,
          cell.targetPoint,
          figma.currentPage,
          edgeLabel,
          connectorOffsetX,
          connectorOffsetY
        );
        if (connection && connection.length > 0) {
          createdNodes.push(...connection);
        }
      }
      createdCount++;
    }

    console.log(`Created ${createdCount} nodes total`);

    // Add to page and select
    if (createdNodes.length > 0) {
      figma.currentPage.selection = createdNodes;
      figma.viewport.scrollAndZoomIntoView(createdNodes);
    }

    figma.ui.postMessage({ type: 'import-complete' });
    console.log(`Successfully imported Draw.io diagram: ${fileName}`);

  } catch (error) {
    console.error('Draw.io import error:', error);

    // If Draw.io parsing failed, try SVG fallback for .svg files
    if (fileName.toLowerCase().includes('.svg')) {
      console.log('Draw.io parsing failed, attempting SVG fallback...');
      try {
        await importSVGToFigma(fileContent, fileName);
        return;
      } catch (svgError) {
        console.error('SVG fallback also failed:', svgError);
        throw new Error(`Both Draw.io and SVG import failed. Draw.io error: ${error instanceof Error ? error.message : 'Unknown error'}. SVG error: ${svgError instanceof Error ? svgError.message : 'Unknown error'}`);
      }
    }

    throw new Error(`Failed to import Draw.io file: ${error instanceof Error ? error.message : 'Unknown error'}`);
  }
}

/**
 * Parse Draw.io XML format
 */
function parseDrawioXML(xmlContent: string, fileName: string): { cells: DrawioCell[] } {
  try {
    console.log('Parsing Draw.io XML content...');
    console.log('Content includes mxfile:', xmlContent.includes('<mxfile'));
    console.log('Content includes mxGraphModel:', xmlContent.includes('<mxGraphModel'));
    console.log('Content includes mxCell:', xmlContent.includes('mxCell'));

    const cells: DrawioCell[] = [];
    let contentToParse = xmlContent;

    // Handle hybrid/embedded files - extract XML data more aggressively
    // This runs for all formats (.drawio, .svg, .png, .html) since they all might have embedded data or wrappers
    if (true) {
      console.log('Searching for embedded Drawio XML structures...');

      // Look for various forms of embedded mxfile data
      let embeddedData = null;

      // Method 1: Pure mxfile elements
      const mxFileMatch = xmlContent.match(/<mxfile[^>]*>[\s\S]*?<\/mxfile>/i);
      if (mxFileMatch) {
        embeddedData = mxFileMatch[0];
        console.log('Found mxfile element');
      }

      // Method 2: mxGraphModel within metadata or other containers  
      if (!embeddedData) {
        const graphModelMatch = xmlContent.match(/<mxGraphModel[^>]*>[\s\S]*?<\/mxGraphModel>/i);
        if (graphModelMatch) {
          embeddedData = graphModelMatch[0];
          console.log('Found mxGraphModel element');
        }
      }

      // Method 3: HTML-encoded content in SVG attributes (MOST COMMON for .drawio.svg)
      if (!embeddedData) {
        // Look for content="&lt;mxfile..." pattern
        const contentAttrMatch = xmlContent.match(/content=["']([^"']+)["']/);
        if (contentAttrMatch) {
          const htmlEncodedContent = contentAttrMatch[1];
          console.log('Found HTML-encoded content:', htmlEncodedContent.substring(0, 100));

          // Decode HTML entities
          const decodedContent = htmlEncodedContent
            .replace(/&lt;/g, '<')
            .replace(/&gt;/g, '>')
            .replace(/&quot;/g, '"')
            .replace(/&apos;/g, "'")
            .replace(/&amp;/g, '&');

          if (decodedContent.includes('<mxfile') || decodedContent.includes('<mxGraphModel')) {
            embeddedData = decodedContent;
            console.log('Successfully decoded Draw.io data from SVG content attribute');
            console.log('Decoded content preview:', embeddedData.substring(0, 200));
          }
        }
      }

      // Method 4: Look for encoded or CDATA sections
      if (!embeddedData) {
        const cdataMatches = xmlContent.match(/<!\[CDATA\[([\s\S]*?)\]\]>/g);
        if (cdataMatches) {
          for (const cdata of cdataMatches) {
            const innerContent = cdata.replace(/<!\[CDATA\[|\]\]>/g, '');
            if (innerContent.includes('mxCell') || innerContent.includes('mxGraphModel')) {
              embeddedData = innerContent;
              console.log('Found Draw.io data in CDATA section');
              break;
            }
          }
        }
      }

      // Method 5: Look in SVG metadata elements
      if (!embeddedData) {
        const metadataMatches = xmlContent.match(/<metadata[^>]*>([\s\S]*?)<\/metadata>/gi);
        if (metadataMatches) {
          for (const metadata of metadataMatches) {
            if (metadata.includes('mxCell') || metadata.includes('mxGraphModel') || metadata.includes('mxfile')) {
              embeddedData = metadata;
              console.log('Found Draw.io data in SVG metadata');
              break;
            }
          }
        }
      }

      // Method 5: Skip base64 decoding (not available in Figma plugin environment)
      // Could be added in future versions with custom base64 decoder

      if (embeddedData) {
        contentToParse = embeddedData;
        console.log('Using extracted embedded data:', contentToParse.substring(0, 300));
      } else {
        console.log('No embedded Draw.io data found, using full content');
      }
    }

    // Find all mxCell elements with multiple patterns, accounting for HTML escapes in .html files
    let cellMatches = contentToParse.match(/<mxCell[^>]*(?:\/>|>[\s\S]*?<\/mxCell>)/g) || [];
    console.log(`Found ${cellMatches.length} mxCell elements with pattern 1`);

    // Try alternative patterns if no cells found
    if (cellMatches.length === 0) {
      // Pattern 1b: HTML-encoded mxCell tags (common in .html exports)
      cellMatches = contentToParse.match(/&lt;mxCell[^&]*(?:(?=&gt;)&gt;|&gt;[\s\S]*?&lt;\/mxCell&gt;)/g) || [];
      console.log(`Found ${cellMatches.length} HTML-encoded mxCell elements with pattern 1b`);
    }

    if (cellMatches.length === 0) {
      // Pattern 2: Self-closing mxCell tags
      cellMatches = contentToParse.match(/<mxCell[^>]*\/>/g) || [];
      console.log(`Found ${cellMatches.length} mxCell elements with pattern 2 (self-closing)`);
    }

    if (cellMatches.length === 0) {
      // Pattern 2b: HTML-encoded Self-closing mxCell tags
      cellMatches = contentToParse.match(/&lt;mxCell[^&]*\/?&gt;/g) || [];
      console.log(`Found ${cellMatches.length} HTML-encoded mxCell elements with pattern 2b`);
    }

    if (cellMatches.length === 0) {
      // Pattern 3: More relaxed mxCell matching
      cellMatches = contentToParse.match(/mxCell[^>]*>/g) || contentToParse.match(/mxCell[^&]*&gt;/g) || [];
      console.log(`Found ${cellMatches.length} mxCell elements with pattern 3 (relaxed)`);
    }

    if (cellMatches.length === 0) {
      // Pattern 4: Look for any elements with Draw.io attributes
      const attributeMatches = contentToParse.match(/[^<]*(?:value|style)=["'][^"']*["'][^>]*>/g) || [];
      console.log(`Found ${attributeMatches.length} elements with Draw.io attributes as fallback`);

      // Try to find object elements as fallback (Draw.io sometimes uses these)
      const objectMatches = contentToParse.match(/<object[^>]*(?:\/>|>[\s\S]*?<\/object>)/g) || [];
      console.log(`Found ${objectMatches.length} object elements as fallback`);

      // Combine fallback patterns if any found
      const fallbackCells: string[] = [...attributeMatches, ...objectMatches];
      if (fallbackCells.length > 0) {
        console.log(`Using ${fallbackCells.length} fallback elements`);
      }
    }

    // Parse found cells
    cellMatches.forEach((cellXML, index) => {
      // Decode the XML snippet first if it was found via HTML encoded pattern
      let decodedXML = cellXML;
      if (cellXML.startsWith('&lt;')) {
        decodedXML = cellXML.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&amp;/g, '&');
      }

      const cell = parseMxCell(decodedXML);
      if (cell) {
        console.log(`Parsed cell ${index}:`, cell);
        cells.push(cell);
      }
    });

    console.log(`Total cells parsed: ${cells.length}`);
    return { cells };
  } catch (error) {
    console.error('XML parsing error:', error);
    return { cells: [] }; // Return empty instead of throwing to allow fallback
  }
}

/**
 * Parse individual mxCell element
 */
function parseMxCell(cellXML: string): DrawioCell | null {
  try {
    console.log('--- PARSING CELL ---');
    console.log('XML Snippet:', cellXML.substring(0, 150) + '...');

    // Extract basic attributes with improved regex - handle both single and double quotes
    const idMatch = cellXML.match(/\bid=["']([^"']*)["']/) || cellXML.match(/\bid=([^\s>]+)/);
    const valueMatch = cellXML.match(/\bvalue=["']([^"']*)["']/) || cellXML.match(/\bvalue=([^\s>]+)/);
    const styleMatch = cellXML.match(/\bstyle=["']([^"']*)["']/) || cellXML.match(/\bstyle=([^\s>]+)/);
    const parentMatch = cellXML.match(/\bparent=["']([^"']*)["']/);
    const connectableMatch = cellXML.match(/\bconnectable=["']?0["']?/);

    // Extract edge attributes for connectors
    const sourceMatch = cellXML.match(/\bsource=["']([^"']*)["']/);
    const targetMatch = cellXML.match(/\btarget=["']([^"']*)["']/);
    const edgeMatch = cellXML.match(/\bedge=["']?1["']?/) || cellXML.match(/\bedge=true/);

    // Also try to get value from text content between tags
    let textValue = '';
    if (valueMatch) {
      textValue = valueMatch[1];
    } else {
      // Try to extract text from inner content
      const innerTextMatch = cellXML.match(/>([^<]+)</);
      if (innerTextMatch) {
        textValue = innerTextMatch[1].trim();
      }
    }

    // Extract geometry with improved parsing - handle self-closing and regular tags
    // Extract geometry with improved parsing - handle self-closing and regular tags with children
    const geometryMatch = cellXML.match(/<mxGeometry[^>]*(?:\/>|>[\s\S]*?<\/mxGeometry>)/) ||
      cellXML.match(/width=["']([^"']*)["']/) && cellXML.match(/height=["']([^"']*)["']/);
    let geometry = null;
    let sourcePoint: { x: number, y: number } | undefined;
    let targetPoint: { x: number, y: number } | undefined;

    if (geometryMatch) {
      const geoXML = geometryMatch[0];
      const x = parseFloat(geoXML.match(/\bx=["']([^"']*)["']/)?.[1] || '0');
      const y = parseFloat(geoXML.match(/\by=["']([^"']*)["']/)?.[1] || '0');
      const width = parseFloat(geoXML.match(/\bwidth=["']([^"']*)["']/)?.[1] || '0');
      const height = parseFloat(geoXML.match(/\bheight=["']([^"']*)["']/)?.[1] || '0');

      console.log(`Extracted geometry for cell: x=${x}, y=${y}, w=${width}, h=${height}`);

      // We must not discard geometry if width/height are 0, because many
      // connection elements and grouping containers legitimately have 0 dimensions.
      // E.g. straight vertical lines have width=0.
      geometry = { x, y, width, height };

      const spMatch = geoXML.match(/<mxPoint[^>]*as=["']sourcePoint["'][^>]*>/);
      if (spMatch) {
        const px = parseFloat(spMatch[0].match(/\bx=["']([^"']*)["']/)?.[1] || '0');
        const py = parseFloat(spMatch[0].match(/\by=["']([^"']*)["']/)?.[1] || '0');
        sourcePoint = { x: px, y: py };
      }

      const tpMatch = geoXML.match(/<mxPoint[^>]*as=["']targetPoint["'][^>]*>/);
      if (tpMatch) {
        const px = parseFloat(tpMatch[0].match(/\bx=["']([^"']*)["']/)?.[1] || '0');
        const py = parseFloat(tpMatch[0].match(/\by=["']([^"']*)["']/)?.[1] || '0');
        targetPoint = { x: px, y: py };
      }

      // Extract array points for fallback routing waypoints
      const pointsMatch = geoXML.match(/<Array as=["']points["']>([\s\S]*?)<\/Array>/);
      if (pointsMatch) {
        const ptMatches = pointsMatch[1].match(/<mxPoint[^>]*>/g) || [];
        const waypoints = ptMatches.map(pt => ({
          x: parseFloat(pt.match(/\bx=["']([^"']*)["']/)?.[1] || '0'),
          y: parseFloat(pt.match(/\by=["']([^"']*)["']/)?.[1] || '0')
        }));

        if (!sourcePoint && !sourceMatch && waypoints.length > 0) {
          sourcePoint = waypoints[0];
        }
        if (!targetPoint && !targetMatch && waypoints.length > 0) {
          targetPoint = waypoints[waypoints.length - 1];
        }
      }
    } else {
      // Try to extract geometry attributes directly from the cell element
      const x = parseFloat(cellXML.match(/\bx=["']([^"']*)["']/)?.[1] || '0');
      const y = parseFloat(cellXML.match(/\by=["']([^"']*)["']/)?.[1] || '0');
      const width = parseFloat(cellXML.match(/\bwidth=["']([^"']*)["']/)?.[1] || '0');
      const height = parseFloat(cellXML.match(/\bheight=["']([^"']*)["']/)?.[1] || '0');

      if (width > 0 && height > 0) {
        geometry = { x, y, width, height };
        console.log('Extracted geometry from cell attributes:', geometry);
      }
    }

    const hasEdges = sourceMatch || targetMatch || sourcePoint || targetPoint;
    const isEdge = !!(edgeMatch || hasEdges);
    const isEdgeLabel = !!(connectableMatch && parentMatch?.[1] && textValue);

    // Skip edge label cells (they'll be attached to their parent edge)
    if (isEdgeLabel) {
      console.log(`Skipping edge label cell - will be attached to parent edge ${parentMatch?.[1]}`);
      // Still return the cell so we can use it later
    }

    if (!geometry && !textValue && !isEdge) {
      console.log('Skipping cell - no geometry, no text value, and not an edge');
      return null;
    }

    const cell: DrawioCell = {
      id: idMatch?.[1] || `cell-${Date.now()}-${Math.random()}`,
      value: decodeHTMLEntities(textValue || ''),
      style: styleMatch?.[1] || '',
      geometry,
      source: sourceMatch?.[1],
      target: targetMatch?.[1],
      parent: parentMatch?.[1],
      isEdge: isEdge,
      isEdgeLabel: isEdgeLabel,
      sourcePoint,
      targetPoint
    };

    console.log('Successfully parsed cell:', cell);
    return cell;
  } catch (error) {
    console.warn('Failed to parse cell:', error, 'XML:', cellXML.substring(0, 100));
    return null;
  }
}

/**
 * Create Figma node from Draw.io cell
 */
async function createFigmaNodeFromCell(cell: DrawioCell, parentFrame: FrameNode | PageNode, offsetX: number, offsetY: number): Promise<SceneNode | null> {
  try {
    const { geometry, style, value } = cell;
    if (!geometry) return null;

    console.log(`Creating node for cell ${cell.id}: geometry=${JSON.stringify(geometry)}, style=${style}, value=${value}`);

    // Determine shape type from style
    const isRounded = style.includes('rounded=1');
    const isEllipse = style.includes('ellipse') || style.includes('circle');
    const isRhombus = style.includes('rhombus') || style.includes('diamond');
    const isRectangle = !isEllipse && !isRhombus;

    // Calculate position
    const adjustedX = geometry.x - offsetX;
    const adjustedY = geometry.y - offsetY;
    const finalWidth = Math.max(geometry.width, 2);
    const finalHeight = Math.max(geometry.height, 2);

    // -----------------------------------------------------------------------
    // RECTANGLES → Use a Frame so text lives INSIDE the shape as a child
    // -----------------------------------------------------------------------
    if (isRectangle) {
      const frameNode = figma.createFrame();
      frameNode.x = adjustedX;
      frameNode.y = adjustedY;
      frameNode.resize(finalWidth, finalHeight);
      frameNode.name = value || `Shape ${cell.id}`;

      // Apply corner radius for rounded rectangles
      if (isRounded) {
        frameNode.cornerRadius = 8;
      }

      // Remove default Figma frame styling (white fill, no stroke)
      frameNode.fills = [];
      frameNode.strokes = [];
      frameNode.clipsContent = true; // Clip text that would overflow the shape boundary

      // Apply Draw.io fill and stroke styling
      applyDrawioStyleToFrame(frameNode, style);

      // Add frame to parent page
      parentFrame.appendChild(frameNode);

      // Embed text inside the frame if there's label content
      if (value && value.trim()) {
        await addTextToFrame(frameNode, value);
      }

      console.log(`Successfully created frame node with embedded text: ${frameNode.name}`);
      return frameNode;
    }

    // -----------------------------------------------------------------------
    // ELLIPSES & RHOMBUSES → Cannot have children in Figma, use group
    // -----------------------------------------------------------------------
    let shapeNode: EllipseNode | PolygonNode;

    if (isEllipse) {
      shapeNode = figma.createEllipse();
    } else {
      // Rhombus/Diamond
      shapeNode = figma.createPolygon();
      shapeNode.pointCount = 4;
    }

    shapeNode.x = adjustedX;
    shapeNode.y = adjustedY;
    shapeNode.resize(finalWidth, finalHeight);
    shapeNode.name = value || `Shape ${cell.id}`;

    applyDrawioStyle(shapeNode, style);
    parentFrame.appendChild(shapeNode);

    // Group shape with text label (since these nodes can't have children)
    if (value && value.trim()) {
      const textNode = await addTextToShape(shapeNode, value);
      if (textNode) {
        const groupNode = figma.group([shapeNode, textNode], parentFrame);
        groupNode.name = value || `Shape ${cell.id}`;
        console.log(`Successfully created grouped shape+text: ${groupNode.name}`);
        return groupNode;
      }
    }

    console.log(`Successfully created non-rect shape node: ${shapeNode.name}`);
    return shapeNode;

  } catch (error) {
    console.warn('Failed to create node from cell:', error);
    return null;
  }
}

/**
 * Apply Draw.io styling to Figma node
 */
function applyDrawioStyle(node: RectangleNode | EllipseNode | PolygonNode, style: string): void {
  try {
    console.log(`Applying style: ${style}`);

    // Parse fill color
    const fillColorMatch = style.match(/fillColor=([^;]*);?/);
    let hasFill = false;

    if (fillColorMatch && fillColorMatch[1] !== 'none' && fillColorMatch[1] !== '') {
      const color = parseDrawioColor(fillColorMatch[1]);
      if (color) {
        node.fills = [{ type: 'SOLID', color }];
        hasFill = true;
        console.log(`Applied fill color: ${fillColorMatch[1]}`);
      }
    }

    // If no fill specified or fill is 'none', use a visible default fill
    if (!hasFill) {
      // Use different colors for different shape types for better visibility
      if (style.includes('rhombus')) {
        node.fills = [{ type: 'SOLID', color: { r: 1, g: 0.9, b: 0.8 } }]; // Light orange for diamonds
      } else if (style.includes('ellipse')) {
        node.fills = [{ type: 'SOLID', color: { r: 0.9, g: 1, b: 0.9 } }]; // Light green for circles
      } else {
        node.fills = [{ type: 'SOLID', color: { r: 0.9, g: 0.95, b: 1 } }]; // Light blue for rectangles
      }
      console.log('Applied default colored fill based on shape type');
    }

    // Parse stroke color and width
    const strokeColorMatch = style.match(/strokeColor=([^;]*);?/);
    const strokeWidthMatch = style.match(/strokeWidth=([^;]*);?/);

    if (strokeColorMatch && strokeColorMatch[1] !== 'none' && strokeColorMatch[1] !== '') {
      const strokeColor = parseDrawioColor(strokeColorMatch[1]);
      const strokeWidth = strokeWidthMatch ? parseFloat(strokeWidthMatch[1]) : 1;

      if (strokeColor) {
        node.strokes = [{
          type: 'SOLID',
          color: strokeColor
        }];
        node.strokeWeight = Math.max(strokeWidth || 1, 0.5); // Minimum stroke width
        console.log(`Applied stroke: color=${strokeColorMatch[1]}, width=${strokeWidth}`);
      }
    } else {
      // Default stroke for visibility - make it more prominent
      node.strokes = [{
        type: 'SOLID',
        color: { r: 0.2, g: 0.2, b: 0.2 } // Dark gray stroke
      }];
      node.strokeWeight = 2; // Thicker default stroke
      console.log('Applied default dark stroke');
    }

  } catch (error) {
    console.warn('Failed to apply styling:', error);
  }
}

/**
 * Apply Draw.io styling to a FrameNode (used for rectangular shapes rendered as frames)
 */
function applyDrawioStyleToFrame(frame: FrameNode, style: string): void {
  try {
    // Parse fill color
    const fillColorMatch = style.match(/fillColor=([^;]*);?/);

    if (fillColorMatch && fillColorMatch[1] !== 'none' && fillColorMatch[1] !== '') {
      const color = parseDrawioColor(fillColorMatch[1]);
      if (color) {
        frame.fills = [{ type: 'SOLID', color }];
      } else {
        frame.fills = [{ type: 'SOLID', color: { r: 0.9, g: 0.95, b: 1 } }];
      }
    } else if (fillColorMatch && fillColorMatch[1] === 'none') {
      frame.fills = []; // Transparent fill
    } else {
      frame.fills = [{ type: 'SOLID', color: { r: 0.9, g: 0.95, b: 1 } }]; // Default light blue
    }

    // Parse stroke color and width
    const strokeColorMatch = style.match(/strokeColor=([^;]*);?/);
    const strokeWidthMatch = style.match(/strokeWidth=([^;]*);?/);

    if (strokeColorMatch && strokeColorMatch[1] !== 'none' && strokeColorMatch[1] !== '') {
      const strokeColor = parseDrawioColor(strokeColorMatch[1]);
      const strokeWidth = strokeWidthMatch ? parseFloat(strokeWidthMatch[1]) : 1;
      if (strokeColor) {
        frame.strokes = [{ type: 'SOLID', color: strokeColor }];
        frame.strokeWeight = Math.max(strokeWidth || 1, 0.5);
        frame.strokeAlign = 'INSIDE';
      }
    } else {
      frame.strokes = [{ type: 'SOLID', color: { r: 0.2, g: 0.2, b: 0.2 } }];
      frame.strokeWeight = 1;
      frame.strokeAlign = 'INSIDE';
    }
  } catch (error) {
    console.warn('Failed to apply frame styling:', error);
  }
}

/**
 * Add centered text INSIDE a FrameNode (text is a child of the frame)
 */
async function addTextToFrame(frame: FrameNode, textContent: string): Promise<TextNode | null> {
  try {
    const fontName = { family: 'Inter', style: 'Regular' };
    await figma.loadFontAsync(fontName);

    const textNode = figma.createText();
    textNode.fontName = fontName;
    textNode.characters = textContent;
    textNode.textAlignHorizontal = 'CENTER';
    textNode.textAlignVertical = 'CENTER';
    textNode.fills = [{ type: 'SOLID', color: { r: 0.1, g: 0.1, b: 0.1 } }];
    textNode.name = `Text: ${textContent.substring(0, 30)}`;

    // Constrain text width to fit inside the frame with padding
    const textPadding = Math.min(8, frame.width * 0.1);
    const maxTextWidth = Math.max(frame.width - textPadding * 2, 10);
    textNode.resize(maxTextWidth, frame.height); // start full height
    textNode.textAutoResize = 'HEIGHT'; // let text grow to natural height first

    // Start at a reasonable font size and shrink until text fits in frame height
    let fontSize = Math.max(Math.min(frame.width / 8, 14), 6);
    textNode.fontSize = fontSize;

    // Shrink font until the text height fits within the frame (min 6px)
    while (textNode.height > frame.height - textPadding * 2 && fontSize > 6) {
      fontSize = Math.max(fontSize - 1, 6);
      textNode.fontSize = fontSize;
    }

    // Fix width to the constrained value after font size is settled
    textNode.resize(maxTextWidth, textNode.height);

    // Append to frame — text is now a child (inside) the shape
    frame.appendChild(textNode);

    // Center the text within the frame
    textNode.x = (frame.width - textNode.width) / 2;
    textNode.y = Math.max(0, (frame.height - textNode.height) / 2);

    console.log(`Embedded text "${textContent}" inside frame at (${textNode.x}, ${textNode.y}), fontSize=${fontSize}`);
    return textNode;

  } catch (error) {
    console.warn('Failed to add text to frame:', error);
    return null;
  }
}

/**
 * Parse Draw.io color format to Figma RGB
 */
function parseDrawioColor(colorStr: string): { r: number; g: number; b: number } | null {
  try {
    if (!colorStr || colorStr === 'none') return null;

    // Remove # if present
    const hex = colorStr.replace('#', '');

    if (hex.length === 6) {
      const r = parseInt(hex.substr(0, 2), 16) / 255;
      const g = parseInt(hex.substr(2, 2), 16) / 255;
      const b = parseInt(hex.substr(4, 2), 16) / 255;
      return { r, g, b };
    }

    // Default to black if parsing fails
    return { r: 0, g: 0, b: 0 };
  } catch (error) {
    return { r: 0, g: 0, b: 0 };
  }
}

/**
 * Add text to a shape
 */
async function addTextToShape(shape: RectangleNode | EllipseNode | PolygonNode, textContent: string): Promise<TextNode | null> {
  try {
    // Load default font completely before setting characters
    const fontName = { family: 'Inter', style: 'Regular' };
    await figma.loadFontAsync(fontName);

    // Create text node
    const textNode = figma.createText();
    textNode.fontName = fontName; // Ensure it uses the loaded font
    textNode.characters = textContent;
    textNode.fontSize = Math.max(Math.min(shape.width / 8, 14), 7); // Scale font size, lowest is 7pt
    textNode.fills = [{ type: 'SOLID', color: { r: 0.1, g: 0.1, b: 0.1 } }]; // Dark gray text

    // Set text alignment
    textNode.textAlignHorizontal = 'CENTER';
    textNode.textAlignVertical = 'CENTER';

    // Instead of completely truncating, force text to wrap within the shape's width 
    // and let its height grow automatically down the box
    textNode.textAutoResize = 'HEIGHT';

    // Constrain text width to fit strictly within shape bounds
    const textPadding = Math.min(8, shape.width * 0.1);
    const maxTextWidth = Math.max(shape.width - textPadding * 2, 10);

    // Apply strict width bounding
    textNode.resize(maxTextWidth, textNode.height);

    // Precisely center the text vertically and horizontally
    textNode.x = shape.x + (shape.width - maxTextWidth) / 2;
    textNode.y = shape.y + (shape.height - textNode.height) / 2;

    textNode.name = `Text: ${textContent.substring(0, 30)}`;

    console.log(`Created text node "${textContent}" at position ${textNode.x}, ${textNode.y}`);

    // Add to same parent as shape
    if (shape.parent && 'appendChild' in shape.parent) {
      shape.parent.appendChild(textNode);
    }

    return textNode;

  } catch (error) {
    console.warn('Failed to add text to shape:', error);
    return null;
  }
}

/**
 * Create connector line between two nodes or coordinate points
 */
async function createConnector(
  edgeCell: DrawioCell,
  sourceNode: SceneNode | undefined,
  targetNode: SceneNode | undefined,
  sourcePoint: { x: number, y: number } | undefined,
  targetPoint: { x: number, y: number } | undefined,
  parentFrame: FrameNode | PageNode,
  labelText: string = '',
  offsetX: number = 0,
  offsetY: number = 0
): Promise<SceneNode[]> {
  try {
    // Basic verification - fail early if absolutely no positional path exists
    if (!sourceNode && !sourcePoint) {
      console.warn("Skipping connector: Missing start node and point");
      return [];
    }
    if (!targetNode && !targetPoint) {
      console.warn("Skipping connector: Missing end node and point");
      return [];
    }

    // Create connector using native FigJam ConnectorNode
    const connector = figma.createConnector();
    connector.name = labelText ? `Connection: ${labelText}` : 'Connection';

    // Use AUTO magnet — FigJam's router picks the best attachment point per connection.
    // Manual direction calculation breaks complex multi-branch diagrams.
    if (sourceNode) {
      connector.connectorStart = { endpointNodeId: sourceNode.id, magnet: 'AUTO' };
    } else if (sourcePoint) {
      connector.connectorStart = { position: { x: sourcePoint.x - offsetX, y: sourcePoint.y - offsetY } };
    }

    if (targetNode) {
      connector.connectorEnd = { endpointNodeId: targetNode.id, magnet: 'AUTO' };
    } else if (targetPoint) {
      connector.connectorEnd = { position: { x: targetPoint.x - offsetX, y: targetPoint.y - offsetY } };
    }

    // Determine path routing style based on Draw.io edge style
    const style = edgeCell.style || '';
    if (style.includes('curved=1')) {
      connector.connectorLineType = 'CURVED';
    } else if (style.includes('edgeStyle=orthogonalEdgeStyle') || style.includes('edgeStyle=elbowEdgeStyle')) {
      connector.connectorLineType = 'ELBOWED';
    } else {
      connector.connectorLineType = 'ELBOWED'; // Default to ELBOWED for cleaner routing around shapes
    }

    // Style the connector line
    connector.strokes = [{ type: 'SOLID', color: { r: 0.3, g: 0.3, b: 0.3 } }];
    connector.strokeWeight = 2;
    connector.connectorEndStrokeCap = 'ARROW_EQUILATERAL';

    // Add connector to parent frame
    parentFrame.appendChild(connector);

    // Add label text
    if (labelText && labelText.trim()) {
      let textFont = connector.text.fontName as FontName;
      if (!textFont || !textFont.family || textFont.family.trim() === '') {
        textFont = { family: 'Inter', style: 'Medium' };
      }
      try {
        await figma.loadFontAsync(textFont);
      } catch (fontError) {
        textFont = { family: 'Inter', style: 'Regular' };
        await figma.loadFontAsync(textFont);
      }
      connector.text.fontName = textFont;
      connector.text.characters = labelText;
      connector.textBackground.fills = [{ type: 'SOLID', color: { r: 1, g: 1, b: 1 } }];
    }

    return [connector];

  } catch (error) {
    console.warn('Failed to create connector:', error);
    return [];
  }
}

/**
 * Create text-only node for elements without geometry
 */
async function createTextNode(cell: DrawioCell, parentFrame: FrameNode | PageNode, offsetX: number, offsetY: number): Promise<TextNode | null> {
  try {
    // Load default font
    await figma.loadFontAsync({ family: 'Inter', style: 'Regular' });

    // Create text node
    const textNode = figma.createText();
    textNode.characters = cell.value;
    textNode.fontSize = 12;
    textNode.fills = [{ type: 'SOLID', color: { r: 0.4, g: 0.4, b: 0.4 } }]; // Medium gray for labels
    textNode.textAlignHorizontal = 'CENTER';

    // Position text nodes near the top-left area in a stacked layout
    // These are typically edge labels that couldn't be attached to specific edges
    const labelCount = Math.floor(Math.random() * 20);
    textNode.x = offsetX + 20;
    textNode.y = offsetY + 20 + (labelCount * 25);

    textNode.name = `Label: ${cell.value.substring(0, 30)}`;

    console.log(`Created standalone text node "${cell.value}" at position ${textNode.x}, ${textNode.y}`);

    // Add to parent
    parentFrame.appendChild(textNode);

    return textNode;
  } catch (error) {
    console.warn('Failed to create text node:', error);
    return null;
  }
}



/**
 * Decode HTML entities in text content
 */
function decodeHTMLEntities(text: string): string {
  if (!text) return '';

  const entities: { [key: string]: string } = {
    '&amp;': '&',
    '&lt;': '<',
    '&gt;': '>',
    '&quot;': '"',
    '&#39;': "'",
    '&apos;': "'",
    '&nbsp;': ' ',
    '&#xA;': '\n',
    '&#10;': '\n',
    '&#13;': '\r'
  };

  // First decode named entities
  let decoded = text.replace(/&[^;]+;/g, entity => entities[entity] || entity);

  // Decode basic HTML markers
  decoded = decoded.replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, "\"")
    .replace(/&apos;/g, "'")
    .replace(/&#39;/g, "'");

  // Then decode numeric entities like &#x20; or &#32;
  decoded = decoded.replace(/&#x([0-9A-Fa-f]+);/g, (match, hex) => {
    try {
      return String.fromCharCode(parseInt(hex, 16));
    } catch (e) {
      return match;
    }
  });

  decoded = decoded.replace(/&#([0-9]+);/g, (match, num) => {
    try {
      return String.fromCharCode(parseInt(num, 10));
    } catch (e) {
      return match;
    }
  });

  // Clean up any remaining HTML tags but preserve text
  decoded = decoded.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();

  return decoded;
}

// Type definitions for Draw.io data structures
interface DrawioCell {
  id: string;
  value: string;
  style: string;
  geometry: {
    x: number;
    y: number;
    width: number;
    height: number;
  } | null;
  source?: string;      // For edge/connector elements
  target?: string;      // For edge/connector elements
  parent?: string;      // Parent cell ID (for edge labels)
  isEdge?: boolean;     // Flag to identify connector elements
  isEdgeLabel?: boolean; // Flag to identify edge label cells
  sourcePoint?: { x: number; y: number }; // Absolute coords for disconnected start
  targetPoint?: { x: number; y: number }; // Absolute coords for disconnected end
}
