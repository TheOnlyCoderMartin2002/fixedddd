(function gameInit() {
    console.log("Game init starting");
    // --- 1. MEMORY LEAK & BROKEN STATE PREVENTION ---
    // Clear any previous game loop to prevent memory leaks and ensure a clean state
    if (window.currentGeminiGameLoop) {
        // Stop the animation frame loop
        cancelAnimationFrame(window.currentGeminiGameLoop);
    }
    
    // --- 1.5 GLOBAL CONSTANTS ---
    window.screenShake = 0;

    function triggerWarpEffect() {
        window.screenShake = 15;
        playEchoPopSound();
        playSingularityBeep(1.0);
    }

    const originalBlockSize = 35;
    let block_size = originalBlockSize;
    let radius = 12; 

    // Reverted canvas dimensions to original size
    const newCanvasWidth = 500; 
    const newCanvasHeight = 375; 

    const gameContainerID = "canvas-game-container";
    const c = document.getElementById(gameContainerID);
    console.log("Canvas element:", c);
    if (!c) {
        console.error("Game Container Not Found");
        return;
    }
    // Apply new dimensions to the canvas element
    c.width = newCanvasWidth;
    c.height = newCanvasHeight;
    c.style.imageRendering = "pixelated"; 
    c.style.border = "6px solid #1a1a1a";
    c.style.outline = "2px solid #00ffff";
    c.style.boxShadow = "0 0 25px rgba(0, 255, 255, 0.3), inset 0 0 15px #000";
    c.style.borderRadius = "4px";

    const ctx = c.getContext("2d");
    console.log("Canvas context:", ctx);
    const canvas_panel = document.getElementById("canvas-game-panel");
    const mainContainer = document.getElementById("container");
    if (canvas_panel) {
        canvas_panel.style.display = "none"; // Keep the canvas hidden until cash-grab-btn is clicked
        canvas_panel.style.height = "auto";
        canvas_panel.style.maxHeight = "none";
    }




    // --- 2. MULTIPLAYER CONNECTION ---
    // Check for custom server URL in query parameters or session storage
    const urlParams = new URLSearchParams(window.location.search);
    const customServerURL = urlParams.get('server');
    const sessionServerURL = sessionStorage.getItem('wealthSimulatorServer');
    
    // Build primary connection URL based on current domain
    let serverURL;
    if (customServerURL) {
        serverURL = customServerURL;
    } else if (sessionServerURL) {
        serverURL = sessionServerURL;
    } else if (window.location.protocol === 'file:') {
        // Running from file://  - use localhost
        serverURL = "http://213.122.111.33:3002";
    } else {
        // Running from HTTP/HTTPS server - use same host
        serverURL = window.location.protocol + "//" + window.location.hostname + ":3002";
    }

    // Fallback URLs for different scenarios (external network support)
    const fallbackURLs = [
        serverURL,
        "http://localhost:3002",
        "http://127.0.0.1:3002",
        "http://192.168.1.188:3002",
        "http://192.168.1.1:3002",
        "http://192.168.0.1:3002",
        "http://10.0.0.1:3002",
        "https://wealth-simulator-server.herokuapp.com", // Example public server
    ];
    
    // Remove duplicates
    const uniqueFallbackURLs = [...new Set(fallbackURLs)];

    let currentURLIndex = 0;
    let socket;

    function tryConnect(urlIndex = 0) {
        if (urlIndex >= uniqueFallbackURLs.length) {
            console.log("❌ All connection attempts failed. Running in offline mode.");
            socket = { emit:()=>{}, on:()=>{}, connected: false };
            return;
        }

        const url = uniqueFallbackURLs[urlIndex];
        console.log(`🔄 Attempting connection (${urlIndex + 1}/${uniqueFallbackURLs.length}): ${url}`);

        socket = io(url, {
            transports: ['websocket', 'polling'],
            timeout: 5000,
            reconnection: false, 
            forceNew: true
        });

        socket.on("connect", () => {
            console.log("✅ Connected to server:", url);
            currentURLIndex = urlIndex;
            setupSocketListeners();
            if (window.playerUsername) {
                socket.emit("joinGame", { username: window.playerUsername });
            } else {
                showUsernamePrompt();
            }
        });

        socket.on("connect_error", (error) => {
            console.log(`❌ Connection failed to ${url}:`, error.message);
            setTimeout(() => tryConnect(urlIndex + 1), 1000);
        });

        socket.on("disconnect", (reason) => {
            console.log("📡 Disconnected from server:", reason);
            if (reason !== "io client disconnect") {
                setTimeout(() => tryConnect(currentURLIndex), 2000);
            }
        });
    };

    function setupSocketListeners() {
        socket.on("maintenanceUpdate", (isActive) => {
            window.maintenanceActive = isActive;
        });

        socket.on("initWorld", (data) => {
            console.log("World Sync Received. Seed:", data.seed);
            noiseSeed = isNaN(data.seed) ? 1337 : (parseInt(data.seed) || 1337);
            triggerWarpEffect();
            window.currentSeedDisplay = data.seed;
            window.currentWorldName = data.name || "Unnamed Universe";
            window.currentWorldOwner = data.owner || null;
            window.worldWidth = data.width || 2500;
            window.worldHeight = data.height || 1024;
            
            // Add to visited private worlds list
            if (data.privacy === "private") {
                let visited = JSON.parse(localStorage.getItem('ws_visited_private') || "[]");
                if (!visited.includes(String(data.seed))) {
                    visited.push(String(data.seed));
                    localStorage.setItem('ws_visited_private', JSON.stringify(visited));
                }
            }
            
            if (data.seed !== "lobby" && window.lastVisitedSeed !== data.seed) {
                window.lastVisitedSeed = data.seed;
                const welcomeMsg = document.getElementById('universe-welcome-msg');
                if (welcomeMsg) welcomeMsg.textContent = "Welcome to " + (data.name || "Unnamed Universe");
                
                // Check ownership status
                const myPlayerId = localStorage.getItem('wealthSimulatorPlayerId');
                window.isOwner = (data.owner !== null && data.owner === myPlayerId);
            }
            
            // Clear current world state
            if (typeof deadBlocks !== 'undefined' && deadBlocks.clear) deadBlocks.clear();
            
            // --- CRITICAL FIX: DESPAWN ALL REMOTE PLAYERS ON WORLD JOIN ---
            for (let id in remotePlayers) delete remotePlayers[id];

            window.anomalyPositions = [];
            window.anomalySet.clear();
            window.brickHousePositions = [];
            window.brickHouseSet.clear();
            window.treePositions = [];
            window.treePositionSet.clear();
            window.generatedHouses.clear();
            window.worldGenerationPhaseComplete = false; // Allow houses to spawn during initial generation
            blocks_storage = [];
            if (window.worldChunks) window.worldChunks.clear();
            activeChunks.clear();
            if (window.loadedChunks) window.loadedChunks.clear(); // Reset chunk cache
            window.bombSet.clear();

            if (data.deadBlocks) {
                data.deadBlocks.forEach(id => deadBlocks.add(id));
            }
            if (data.placedBlocks) {
                data.placedBlocks.forEach(block => {
                    if (Math.abs(block.gx - 17) <= 2 && Math.abs(block.gy - 17) <= 2 && (block.gx !== 17 || block.gy !== 17)) return;
                    block.is_placed = true; // Protect server-synced blocks from culling
                    addBlockToWorld(block);
                    activeChunks.add(block.id);
                    deadBlocks.delete(block.id); // Ensure placed blocks are not marked as dead
                });
            }

            window.isWorldLoading = true;
            window.worldLoadingStart = Date.now();

            // Universal Spawn Anchor: Positioned at exact center of the spawn portal
            const groundLevel = Math.floor(data.height / 2);
            const centerGx = Math.floor(data.width / 2);
            const sx = centerGx * block_size + (block_size / 2);
            const sy = (groundLevel - 1) * block_size + (block_size / 2); // Center of portal block
            window.respawnPoint = { x: sx, y: sy };
            x_pos = targetX = sx; 
            y_pos = targetY = sy;

            // --- ASYNCHRONOUS CHUNK SYNTHESIS SETUP ---
            // Replaces synchronous pre-generation to track progress on UI
            const prepareSynthesisQueue = () => {
                const playerCx = Math.floor(x_pos / (block_size * CHUNK_SIZE));
                const playerCy = Math.floor(y_pos / (block_size * CHUNK_SIZE));
                
                window.synthesisQueue = [];
                // Queue a 7x7 chunk area around spawn for robust initial load
                for (let cx = playerCx - 3; cx <= playerCx + 3; cx++) {
                    for (let cy = playerCy - 3; cy <= playerCy + 3; cy++) {
                        const chunkKey = `${cx},${cy}`;
                        if (!window.loadedChunks.has(chunkKey)) {
                            window.synthesisQueue.push({cx, cy, groundLevel});
                        }
                    }
                }
                window.totalSynthesisGoal = window.synthesisQueue.length || 1;
                window.synthesizedCount = 0;
                console.log(`📡 Synthesis Protocol: ${window.totalSynthesisGoal} chunks queued for generation.`);
            };

            prepareSynthesisQueue();

            if (!window.firstLoadComplete) {
                window.firstLoadComplete = true;
                generate();
            }
        });

        socket.on("initDeadBlocks", (ids) => {
            ids.forEach(id => deadBlocks.add(id));
            blocks_storage = blocks_storage.filter(b => !deadBlocks.has(b.id));
        });

        socket.on("currentPlayers", (players) => {
            for (let key in remotePlayers) delete remotePlayers[key];
            Object.keys(players).forEach((id) => {
                if (id !== socket.id) remotePlayers[id] = players[id];
            });

                // --- SPAWN SAFETY: Check for player overlap at anchor ---
                let overlap = true;
                let attempts = 0;
                while (overlap && attempts < 15) {
                    overlap = false;
                    for (let id in remotePlayers) {
                        const p = remotePlayers[id];
                        if (Math.hypot(x_pos - p.x, y_pos - p.y) < radius * 2.5) {
                            overlap = true;
                            // Shift spawn slightly if occupied
                            x_pos = targetX += (Math.random() - 0.5) * originalBlockSize;
                            y_pos = targetY += (Math.random() - 0.5) * originalBlockSize;
                            break;
                        }
                    }
                    attempts++;
                }
        });

        socket.on("playerUpdate", (data) => {
            if (data.id !== socket.id) {
                const prev = remotePlayers[data.id];
                if (prev) {
                    data.vx = data.x - prev.x;
                    data.vy = data.y - prev.y;
                }
                remotePlayers[data.id] = data;
            }
        });

        socket.on("playerLeave", (id) => {
            delete remotePlayers[id];
        });

        socket.on("syncBlockDestruction", (blockId) => {
            deadBlocks.add(blockId);
            blocks_storage = blocks_storage.filter(b => b.id !== blockId);
        });

        socket.on("syncBlockPlacement", (blockData) => {
            blockData.is_placed = true; // Ensure remote blocks persist
            addBlockToWorld(blockData);
            activeChunks.add(blockData.id);
            deadBlocks.delete(blockData.id);
        });

        socket.on("blockUpdate", (data) => {
            const block = blocks_storage.find(b => b.id === data.id);
            if (block) {
                if (data.state !== undefined) block.state = data.state;
                if (data.is_solid !== undefined) block.is_solid = data.is_solid;
                if (data.items !== undefined) block.items = data.items;
                if (data.houseBrickColor !== undefined) block.houseBrickColor = data.houseBrickColor;
                if (data.climbing !== undefined) block.climbing = data.climbing;
                if (data.color !== undefined) block.color = data.color;
                // Refresh UI if this chest is currently open
                if (window.currentChestBlock && window.currentChestBlock.id === data.id) {
                    updateChestUI(window.currentChestBlock);
                }
            }
        });

        socket.on("chatMessage", (data) => {
            const chatBox = document.getElementById('game-comms-messages');
            if (chatBox) {
                const msgDiv = document.createElement('div');
                msgDiv.style.cssText = "margin-bottom: 10px; word-break: break-word; line-height: 1.2; border-left: 3px solid #00ffff; padding-left: 10px; background: rgba(255,255,255,0.05); padding: 8px; border-radius: 0 5px 5px 0;";
                msgDiv.innerHTML = `
                    <div style="color:#00ffff; font-weight:bold; font-size:10px; text-transform:uppercase; margin-bottom:4px;">${data.name}</div>
                    <div style="color:#ffffff !important; font-size:14px; font-weight:normal;">${data.text}</div>
                `;
                chatBox.appendChild(msgDiv);
                chatBox.scrollTop = chatBox.scrollHeight;

                playAudio5(); // Play notification sound on message

                // Visual cue if chat is closed
                const chatBtn = document.getElementById('game-chat-btn');
                if (chatBtn && document.getElementById('game-chat-window').style.display === 'none') {
                    chatBtn.style.border = '2px solid #00ffff';
                    setTimeout(() => chatBtn.style.border = '', 2000);
                }
            }
        });

        socket.on("initPosition", (data) => {
            x_pos = Math.floor(data.x / originalBlockSize) * originalBlockSize + originalBlockSize / 2;
            y_pos = Math.floor(data.y / originalBlockSize) * originalBlockSize + originalBlockSize / 2;
            targetX = x_pos;
            targetY = y_pos;
        });

        socket.on("announcement", (msg) => {
            const banner = document.createElement("div");
            banner.innerText = msg;
            banner.style = "position:fixed; top:20px; left:50%; transform:translateX(-50%); background:rgba(0,255,255,0.8); color:black; padding:10px 20px; border-radius:20px; font-family:sans-serif; font-weight:bold; z-index:2000; pointer-events:none;";
            document.body.appendChild(banner);
            setTimeout(() => banner.remove(), 3000);
        });

        socket.on("playerDamaged", (data) => {
            // Receives damage from another player
            if (data.targetId === socket.id) {
                window.playerHealth = Math.max(0, data.newHealth);
                window.playerShield = data.newShield || 0;

                // Play damage sound
                playDamageSound();
                // Trigger heart reduction animation
                triggerHeartReductionFlash();
                if (window.playerHealth === 0 && !window.playerDied) {
                    window.playerDied = true;
                    showDeathDialog(data.killerName || "Unknown");
                }
            }
        });

        socket.on("playerHealthUpdate", (data) => {
            // Update remote player health
            if (remotePlayers[data.id]) {
                remotePlayers[data.id].health = data.health;
                remotePlayers[data.id].shield = data.shield || 0;
            }
        });

        socket.on("projectileFired", (data) => {
            // Add projectile from another player
            if (data.ownerId !== socket.id) {
                const projectile = {
                    ...data,
                    isRemote: true // Mark as coming from another player
                };
                if (!window.remoteProjectiles) window.remoteProjectiles = [];
                window.remoteProjectiles.push(projectile);
            }
        });

        socket.on("projectileUpdate", (data) => {
            // Update projectile from another player
            if (data.ownerId !== socket.id) {
                if (!window.remoteProjectiles) window.remoteProjectiles = [];
                
                if (data.isActive === false) {
                    // Remove inactive laser
                    window.remoteProjectiles = window.remoteProjectiles.filter(p => p.id !== data.id);
                } else {
                    // Update existing projectile
                    const existing = window.remoteProjectiles.find(p => p.id === data.id);
                    if (existing) {
                        Object.assign(existing, data);
                    } else {
                        // Add if not found
                        window.remoteProjectiles.push({...data, isRemote: true});
                    }
                }
            }
        });

        socket.on("publicWorldsList", (list) => {
            const container = document.getElementById('public-worlds-container');
            if (!container) return;
            container.innerHTML = list.length === 0 ? '<div style="color:#555; font-size:10px; padding:10px;">NO ACTIVE HUBS DETECTED</div>' : '';
            list.forEach(w => {
                const row = document.createElement('div');
                row.className = 'public-world-item';
                const isFeatured = w.featured === true;
                
                // Apply unique styling for featured worlds (lobby)
                if (isFeatured) {
                    row.style.cssText = "padding:10px; border:2px solid #00ffff; font-size:11px; cursor:pointer; background:linear-gradient(135deg, rgba(0,255,255,0.15) 0%, rgba(0,100,255,0.1) 100%); margin-bottom:6px; border-radius:6px; box-shadow:0 0 15px rgba(0,255,255,0.3), inset 0 0 10px rgba(0,255,255,0.1);";
                } else {
                    row.style.cssText = "padding:8px; border-bottom:1px solid #222; font-size:11px; cursor:pointer; background:rgba(255,255,255,0.02); margin-bottom:2px;";
                }
                
                row.innerHTML = `
                    <div style="display:flex; justify-content:space-between; align-items:center;">
                        <div style="display:flex; align-items:center; gap:8px; flex:1;">
                            ${isFeatured ? '<span style="color:#00ffff; font-weight:bold; font-size:12px; background:rgba(0,255,255,0.3); padding:2px 6px; border-radius:3px; text-transform:uppercase;">★ FEATURED</span>' : ''}
                            <span style="color:${isFeatured ? '#00ffff' : '#0f0'}; font-weight:bold;">${(w.name || "UNNAMED").toUpperCase()}${isFeatured ? '' : ' (SEED: ' + w.seed + ')'}</span>
                        </div>
                        <span style="color:#aaa;">${w.count} 👥</span>
                    </div>
                    <div class="join-action-area" style="display:none; margin-top:8px; animation: fadeIn 0.2s;">
                        <button class="join-hub-btn" style="width:100%; padding:6px; background:#00ffff; color:#000; border:none; border-radius:4px; font-weight:bold; cursor:pointer; font-size:10px; ${isFeatured ? 'box-shadow: 0 0 10px rgba(0,255,255,0.5);' : ''}">JOIN WORLD</button>
                    </div>
                `;
                row.onclick = (e) => {
                    const actionArea = row.querySelector('.join-action-area');
                    const isOpen = actionArea.style.display === 'block';
                    document.querySelectorAll('.join-action-area').forEach(a => a.style.display = 'none');
                    actionArea.style.display = isOpen ? 'none' : 'block';
                };
                row.querySelector('.join-hub-btn').onclick = (e) => {
                    e.stopPropagation();
                    const playerId = generatePlayerUniqueId(window.playerUsername || 'Player');
                    // When joining public worlds from the hub list, never send isPrivate flag
                    if (w.seed === "lobby") {
                        secureWorldSwitch({ newSeed: "lobby", worldName: "Central Lobby", playerId, width: 2500, height: 1024 });
                    } else {
                        secureWorldSwitch({ newSeed: w.seed, worldName: w.name, playerId });
                    }
                    // This ensures existing worlds keep their privacy settings
                    secureWorldSwitch({ newSeed: w.seed, worldName: w.name, playerId });
                    const worldPanel = document.getElementById('world-panel');
                    if (worldPanel) worldPanel.style.display = 'none';
                };
                container.appendChild(row);
            });
        });

        socket.on("seedAuthResult", (data) => {
            if (!data.success) {
                const status = document.getElementById('seed-search-status');
                status.style.color = "#ff4444";
                status.textContent = "✖ ACCESS DENIED: INVALID PASSWORD";
                // Ensure field is cleared and button re-evaluates
                document.getElementById('join-world-pass-input').value = "";
                validateJoinInput();
            }
        });

        socket.on("visitedWorldsMetadata", (list) => {
            const container = document.getElementById('visited-private-worlds-container');
            if (!container) return;
            container.innerHTML = '';
            list.forEach(w => {
                const row = document.createElement('div');
                row.style.cssText = "padding:8px; border-bottom:1px solid #404; font-size:11px; cursor:pointer; background:rgba(255,0,255,0.05); margin-bottom:2px; display:flex; justify-content:space-between; align-items:center; border-radius:4px;";
                row.innerHTML = `
                    <span style="color:#ff00ff; font-weight:bold; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; max-width:180px;">${(w.name || "UNNAMED").toUpperCase()}</span>
                    <button class="join-visited-btn" style="padding:4px 8px; background:#800080; color:white; border:none; border-radius:4px; font-weight:bold; cursor:pointer; font-size:9px; flex-shrink:0;">JOIN</button>
                `;
                row.querySelector('.join-visited-btn').onclick = (e) => {
                    e.stopPropagation();
                    document.getElementById('seed-search-input').value = w.seed;
                    // Trigger search to show password field
                    socket.emit("checkSeed", w.seed);
                };
                container.appendChild(row);
            });
        });

        socket.on("seedStatus", (data) => {
            const status = document.getElementById('seed-search-status');
            const btn = document.getElementById('join-seed-btn');
            const input = document.getElementById('seed-search-input');
            
            // Prevent updating if the user has changed the input since the request was sent
            if (input.value.trim() !== data.seed) return;

            if (data.exists) {
                if (data.privacy === "private") {
                    status.style.color = "#ffa500";
                    status.textContent = `🔒 PRIVATE: ${(data.name || "UNNAMED").toUpperCase()}`;
                    input.style.borderColor = "#ffa500";
                    document.getElementById('search-password-container').style.display = 'block';
                    btn.disabled = false; 
                    btn.style.background = "#800080";
                    btn.style.cursor = "pointer";
                } else {
                    status.style.color = "#00ffff";
                    document.getElementById('search-password-container').style.display = 'none';
                    status.textContent = "✖ JOIN ABORTED: USE PUBLIC HUB LIST. THIS INPUT ONLY ACCEPTS PRIVATE SEEDS!";
                    input.style.borderColor = "#00ffff";
                    btn.disabled = true;
                    btn.style.background = "#444";
                    btn.style.cursor = "not-allowed";
                }
            } else {
                status.style.color = "#ff4444";
                status.textContent = "✖ SEED NOT FOUND IN MULTIVERSE";
                input.style.borderColor = "#ff4444";
                btn.disabled = true;
                btn.style.background = "#444";
                btn.style.cursor = "not-allowed";
            }
        });

    }

    // --- ITEM TRANSFER INTERFACE ---
    function showTransferDialog(itemData, source, target, blockId = null) {
        const existing = document.getElementById('transfer-dialog');
        if (existing) existing.remove();

        const overlay = document.createElement('div');
        overlay.id = 'transfer-dialog';
        overlay.style.cssText = "position:fixed; top:0; left:0; width:100%; height:100%; background:rgba(0,0,0,0.7); z-index:30000000; display:flex; justify-content:center; align-items:center; font-family:monospace;";
        
        const maxAmount = source === 'inventory' ? (window.inventory[itemData.type] || 0) : itemData.amount;
        if (maxAmount <= 0) return;

        const dialog = document.createElement('div');
        dialog.style.cssText = "background:#111; border:2px solid #00ffff; padding:25px; border-radius:12px; width:280px; text-align:center; color:white; box-shadow:0 0 30px rgba(0,255,255,0.2);";
        
        const iconMap = {
            torch: '🔦', campfire: '🔥', cash: '🌈', solid: '✖', stone: '🪨', brick: '🧱', portal: '🌀', 
            void: '🕳️', whitehole: '⚪', wood: '🪵', leaf: '🍃', chair: '🪑', table: '🗄️', 
            plank: '📏', window: '🪟', door: '🚪', orb: '💠', chest: '🧰', ladder: '🪜', stick: '🥢'
        };

        dialog.innerHTML = `
            <h3 style="margin:0 0 15px 0; color:#00ffff;">TRANSFER PROTOCOL</h3>
            <div style="font-size:24px; margin-bottom:10px;">${iconMap[itemData.type] || '📦'}</div>
            <div style="color:#aaa; font-size:11px; margin-bottom:20px;">MOVING: ${itemData.type.toUpperCase()}</div>
            
            <input type="range" id="transfer-slider" min="1" max="${maxAmount}" value="${maxAmount}" style="width:100%; margin-bottom:15px; accent-color:#00ffff;">
            <div style="display:flex; justify-content:center; align-items:center; gap:10px; margin-bottom:20px;">
                <input type="number" id="transfer-num" min="1" max="${maxAmount}" value="${maxAmount}" style="width:60px; background:#000; border:1px solid #333; color:#0f0; padding:5px; text-align:center; border-radius:4px;">
                <span style="color:#666;">/ ${maxAmount}</span>
            </div>

            <div style="display:grid; grid-template-columns:1fr 1fr; gap:10px;">
                <button id="transfer-confirm-btn" style="padding:10px; background:#00ffff; color:#000; border:none; border-radius:4px; font-weight:bold; cursor:pointer;">TRANSFER</button>
                <button id="transfer-cancel-btn" style="padding:10px; background:#333; color:#fff; border:none; border-radius:4px; cursor:pointer;">CANCEL</button>
            </div>
        `;

        overlay.appendChild(dialog);
        document.body.appendChild(overlay);

        const slider = document.getElementById('transfer-slider');
        const numInput = document.getElementById('transfer-num');
        
        slider.oninput = () => numInput.value = slider.value;
        numInput.oninput = () => {
            let val = parseInt(numInput.value) || 1;
            if (val > maxAmount) val = maxAmount;
            if (val < 1) val = 1;
            slider.value = val;
        };

        document.getElementById('transfer-cancel-btn').onclick = () => overlay.remove();
        document.getElementById('transfer-confirm-btn').onclick = () => {
            const amount = parseInt(numInput.value);
            if (source === 'inventory') {
                executeMoveToChest(itemData.type, amount);
            } else {
                executeLootFromChest(blockId, itemData.index, amount);
            }
            overlay.remove();
        };
    }

    function executeMoveToChest(itemType, amount) {
        if (!window.currentChestBlock) return;
        const chest = window.currentChestBlock;
        if ((window.inventory[itemType] || 0) < amount) return;

        const emptyIdx = chest.items.findIndex(i => i === null);
        if (emptyIdx === -1) return alert("Storage Capacity Reached: Chest is full.");

        chest.items[emptyIdx] = { type: itemType, amount: amount };
        window.inventory[itemType] -= amount;
        
        playOrbSound();
        updateAllResourceDisplays();
        updateInventoryPanelUI();
        updateChestUI(chest);
        if (socket && socket.connected) socket.emit("blockUpdate", { id: chest.id, items: chest.items });
    }

    function executeLootFromChest(blockId, slotIdx, amount) {
        const block = blocks_storage.find(b => b.id === blockId);
        if (!block || !block.items[slotIdx]) return;
        
        const item = block.items[slotIdx];
        const type = item.type;
        
        if (type === 'cash') window.user_fund_balance += amount;
        else if (type === 'orb') window.orbs_balance += amount;
        else window.inventory[type] = (window.inventory[type] || 0) + amount;

        block.items[slotIdx] = null;
        playOrbSound();
        updateAllResourceDisplays();
        updateChestUI(block);
        if (socket && socket.connected) socket.emit("blockUpdate", { id: block.id, items: block.items });
    }

    // --- JOIN GUARD SYSTEM ---
    function secureWorldSwitch(targetData) {
        if (window.currentSeedDisplay !== "lobby" && window.currentSeedDisplay !== targetData.newSeed) {
            if (document.getElementById('leave-confirm-dialog')) return;
            
            const dialog = document.createElement('div');
            dialog.id = 'leave-confirm-dialog';
            dialog.style.cssText = "position:fixed; top:50%; left:50%; transform:translate(-50%,-50%); background:rgba(10,0,0,0.95); border:2px solid #ff4444; padding:30px; border-radius:15px; text-align:center; z-index:22000000; box-shadow:0 0 40px rgba(255,0,0,0.4); font-family:monospace;";
            dialog.innerHTML = `
                <h2 style="color:#ff4444; margin-top:0;">DIMENSIONAL BRIDGE WARNING</h2>
                <p style="color:#fff; margin:20px 0;">You are currently active in Dimension <b>${window.currentSeedDisplay}</b>.<br>Joining a new world will terminate your current session link.</p>
                <div style="display:flex; gap:10px; justify-content:center;">
                    <button id="confirm-leave-btn" style="padding:12px 20px; background:#ff4444; color:white; border:none; border-radius:6px; cursor:pointer; font-weight:bold;">LEAVE & TRANSITION</button>
                    <button id="cancel-leave-btn" style="padding:12px 20px; background:#444; color:#ccc; border:none; border-radius:6px; cursor:pointer;">ABORT</button>
                </div>
            `;
            document.body.appendChild(dialog);
            
            document.getElementById('confirm-leave-btn').onclick = () => {
                socket.emit("switchWorld", targetData);
                dialog.remove();
                triggerWarpEffect();
            };
            document.getElementById('cancel-leave-btn').onclick = () => {
                dialog.remove();
            };
        } else {
            socket.emit("switchWorld", targetData);
        }
    }

    // Start connection attempts
    tryConnect();
    
    window.remotePlayers = {}; 
    let remotePlayers = window.remotePlayers; 
    
    let deadBlocks = new Set(); 
    let blocks_storage = [];
    window.worldChunks = new Map();
    const CHUNK_SIZE = 16;
    let activeChunks = new Set();
    let rewards_storage = [];
    
    window.loadedChunks = new Set();

    window.worldWidth = 2500;
    window.worldHeight = 1024;

    // Initialize balances
    if (typeof window.orbs_balance === 'undefined') window.orbs_balance = 0;
    window.playerDirection = {x: 0, y: -1}; // Default facing up
    window.playerFacingDir = 1; // Default facing right
    window.lastShotTime = 0; // For peashooter fire rate
    window.peashooter_level = 0;
    window.isFiringLaser = false; // Track if laser fire button is held
    window.peashooterUpgradeCost = 200;
    window.laser_level = 0;
    window.laserUpgradeCost = 300;
    window.vulcan_level = 0;
    window.vulcanUpgradeCost = 500;
    window.peashooterBaseFireRate = 4; // Improved base fire rate
    window.laserGunBasePower = 1; // Base power multiplier control
    window.projectiles = []; // Ensure projectiles array is initialized
    window.remoteProjectiles = []; // Ensure remote array is initialized
    window.vulcanMinigunBaseFireRate = 15; // High fire rate for minigun
    window.vulcanUpgradeCost = 1000;
    window.purchased_weapons = {}; // Track all purchased weapons
    window.playerHealth = 5; // Player health (5 hearts)
    window.lastDamageTime = 0; // Cooldown for damage to same player
    window.heartFlashTime = 0; // For heart reduction animation
    window.playerShield = 0; // Shield stacks
    window.speedBoost = false; // Speed boost active status
    window.speedBoostEndTime = 0; // When speed boost expires
    window.orbMagnet = false; // Orb magnet active status
    window.orbMagnetEndTime = 0; // When orb magnet expires
    window.playerVelY = 0; // Vertical velocity for physics
    // --- PERFORMANCE OPTIMIZATION: Spatial Index Caches ---
    // These Sets replace expensive .some() lookups with O(1) hash lookups
    window.brickHouseSet = new Set(); // Fast lookup: "gx,gy"
    window.treePositionSet = new Set(); // Fast lookup: "gx,gy"
    window.anomalySet = new Set(); // Fast lookup: "gx,gy"
    window.bombSet = new Set(); // Fast lookup: block ids for bombs
    
    // Original arrays kept for iteration when needed
    window.brickHousePositions = []; // Track house locations for exclusion zones
    window.generatedHouses = new Set(); // Persistent tracking to prevent regeneration
    window.treePositions = []; // Track tree locations
    window.anomalyPositions = []; // Track Void/WhiteHole positions for separation
    
    // --- PERFORMANCE OPTIMIZATION: Frame Time Tracking ---
    window.frameTimeData = { lastFrameTime: 0, avgFrameTime: 0, fps: 60, frameCount: 0, slowFrames: 0 };
    window.targetFPS = 60; // Can be adjusted by user
    window.frameTimeBuffer = []; // Rolling buffer of last 60 frame times
    
    window.selectedBuildBlock = null; // Currently selected block for building
    window.joystickData = {
        active: false,
        centerX: 0,
        centerY: 0,
        angle: 0,
        distance: 0,
        touchId: null
    };
    window.mouseGridX = 0;
    window.mouseGridY = 0;
    window.respawnPoint = { x: originalBlockSize / 2, y: originalBlockSize / 2 };
    window.voidContactTime = {}; // Track orbit time for each void
    window.purchased_special_blocks = { portal: false, void: false, whitehole: false };
    window.playerDied = false; // Flag to prevent multiple death triggers
    window.currentSeedDisplay = "1337";
    window.inventory = { 
        torch: 0, 
        campfire: 0, 
        ladder: 0,
        stick: 0,
        cash: 0, 
        solid: 0, 
        stone: 0, 
        brick: 0, 
        portal: 0, 
        void: 0, 
        whitehole: 0,
        wood: 0,
        plank: 0,
        chest: 0,
        chair: 0,
        table: 0,
        leaf: 0,
        door: 0,
        trapdoor: 0,
        window: 0
    };
    window.firstLoadComplete = false;
    window.worldLoadingStart = 0;
    window.isWorldLoading = false;
    window.synthesisQueue = [];
    window.totalSynthesisGoal = 0;
    window.synthesizedCount = 0;
    window.lastVisitedSeed = null;
    window.weatherState = { type: 'clear', nextChange: Date.now() + 300000 };

    // Initialize UI throttling flags early to avoid TDZ ReferenceErrors during initial state sync
    let uiUpdateScheduled = false;
    let invUpdateScheduled = false;

    // --- PLAYER DATA PERSISTENCE FUNCTIONS (SERVER-BASED) ---
    function generatePlayerUniqueId(username) {
        // Create a stable ID based on username + device fingerprint
        const sanitized = String(username).replace(/[^a-zA-Z0-9_-]/g, '_').substring(0, 20);
        const stored = localStorage.getItem('wealthSimulatorPlayerId');
        if (stored) return stored;
        
        const timestamp = Date.now();
        const random = Math.random().toString(36).substring(2, 8);
        const playerId = `${sanitized}_${timestamp}_${random}`;
        localStorage.setItem('wealthSimulatorPlayerId', playerId);
        return playerId;
    }

    function savePlayerProgressToServer() {
        if (!socket || !socket.connected) {
            console.warn("⚠️ Cannot save player data: Socket not connected");
            return;
        }

        const playerId = generatePlayerUniqueId(window.playerUsername || 'Player');
        const playerData = {
            playerId: playerId,
            username: window.playerUsername,
            inventory: window.inventory || {},
            weapons: window.purchased_weapons || {},
            orbs_balance: window.orbs_balance || 0,
            isClimbing: window.isClimbing || false,
            user_diamond_balance: window.user_diamond_balance || 0,
            purchased_weapons: window.purchased_weapons || {},
            purchased_special_blocks: window.purchased_special_blocks || {},
            peashooter_level: window.peashooter_level || 0,
            laser_level: window.laser_level || 0,
            vulcan_level: window.vulcan_level || 0,
            playerShield: window.playerShield || 0,
            speedBoost: window.speedBoost || false,
            orbMagnet: window.orbMagnet || false,
            playerHealth: window.playerHealth || 5,
            user_fund_balance: window.user_fund_balance || 0,
            user_savings_balance: window.user_savings_balance || 0,
            user_tycoon_score: window.user_tycoon_score || 0,
            user_free_spins_balance: window.user_free_spins_balance || 0,
            user_super_spins_balance: window.user_super_spins_balance || 0,
            user_mega_spins_balance: window.user_mega_spins_balance || 0,
            user_ultra_spins_balance: window.user_ultra_spins_balance || 0,
            user_divine_spins_balance: window.user_divine_spins_balance || 0,
            user_cosmic_spins_balance: window.user_cosmic_spins_balance || 0,
            user_trivia_high_score: window.user_trivia_high_score || 0,
            total_cash_farms_income: window.total_cash_farms_income || 0,
            total_boards_completed: window.total_boards_completed || 0,
            total_slots_revealed: window.total_slots_revealed || 0,
            total_farm_click_count: window.total_farm_click_count || 0,
            total_cash_farm_income_count: window.total_cash_farm_income_count || 0,
            task_9_completion_status: window.task_9_completion_status || false,
            total_tasks_completed: window.total_tasks_completed || 0,
            total_income_upgrades_count: window.total_income_upgrades_count || 0,
            user_trivia_attempts: window.user_trivia_attempts || 0,
            user_trivia_match_cash_won_total: window.user_trivia_match_cash_won_total || 0,
            user_loan_debt: window.user_loan_debt || 0,
            user_loan_interest: window.user_loan_interest || 0,
            total_upgrades_income: window.total_upgrades_income || 0
        };

        socket.emit("savePlayerData", playerData);
        console.log("🔄 Player progress saved to server:", playerId);
    }

    function loadPlayerProgressFromServer(playerId) {
        if (!socket || !socket.connected) {
            console.warn("⚠️ Cannot load player data: Socket not connected");
            return;
        }

        socket.emit("loadPlayerData", { playerId: playerId }, (response) => {
            if (response && response.status === "success" && response.data) {
                const data = response.data;
                console.log("📂 Player data loaded from server:", playerId);
                
                // Restore all player data
                window.orbs_balance = data.orbs_balance || 0;
                window.user_diamond_balance = data.user_diamond_balance || 0;
                window.purchased_weapons = data.purchased_weapons || {};
                window.purchased_special_blocks = data.purchased_special_blocks || {};
                window.peashooter_level = data.peashooter_level || 0;
                window.laser_level = data.laser_level || 0;
                window.vulcan_level = data.vulcan_level || 0;
                window.playerShield = data.playerShield || 0;
                window.speedBoost = data.speedBoost || false;
                window.orbMagnet = data.orbMagnet || false;
                window.playerHealth = data.playerHealth || 5;
                
                // Restore inventory
                if (data.inventory) {
                    for (let key in window.inventory) {
                        if (data.inventory[key] !== undefined) {
                            window.inventory[key] = data.inventory[key] || 0;
                        }
                    }
                }
                
                // Restore all game balances
                window.user_fund_balance = data.user_fund_balance || 0;
                window.user_savings_balance = data.user_savings_balance || 0;
                window.user_tycoon_score = data.user_tycoon_score || 0;
                window.user_free_spins_balance = data.user_free_spins_balance || 0;
                window.user_super_spins_balance = data.user_super_spins_balance || 0;
                window.user_mega_spins_balance = data.user_mega_spins_balance || 0;
                window.user_ultra_spins_balance = data.user_ultra_spins_balance || 0;
                window.user_divine_spins_balance = data.user_divine_spins_balance || 0;
                window.user_cosmic_spins_balance = data.user_cosmic_spins_balance || 0;
                window.user_trivia_high_score = data.user_trivia_high_score || 0;
                window.total_cash_farms_income = data.total_cash_farms_income || 0;
                window.total_boards_completed = data.total_boards_completed || 0;
                window.total_slots_revealed = data.total_slots_revealed || 0;
                window.total_farm_click_count = data.total_farm_click_count || 0;
                window.total_cash_farm_income_count = data.total_cash_farm_income_count || 0;
                window.task_9_completion_status = data.task_9_completion_status || false;
                window.total_tasks_completed = data.total_tasks_completed || 0;
                window.total_income_upgrades_count = data.total_income_upgrades_count || 0;
                window.user_trivia_attempts = data.user_trivia_attempts || 0;
                window.user_trivia_match_cash_won_total = data.user_trivia_match_cash_won_total || 0;
                window.user_loan_debt = data.user_loan_debt || 0;
                window.user_loan_interest = data.user_loan_interest || 0;
                window.total_upgrades_income = data.total_upgrades_income || 0;
                
                updateAllResourceDisplays();
            }
        });
    }

    function loadWorldFromServer(seed) {
        if (!socket || !socket.connected) {
            console.warn("⚠️ Cannot load world data: Socket not connected");
            return null;
        }

        return new Promise((resolve) => {
            socket.emit("loadWorldData", { seed: seed }, (response) => {
                if (response && response.status === "success" && response.data) {
                    const worldData = response.data;
                    console.log("📂 World data loaded from server:", seed);
                    resolve(worldData);
                } else {
                    console.log("ℹ️ No saved world data found for seed:", seed);
                    resolve(null);
                }
            });
        });
    }

    let chosenMethod = null;
    let worldIsPrivate = false;

    // FPS Tracking
    let lastTime = performance.now();
    let frameCount = 0;
    let fps = 0;

    // Initialize Web Audio API for damage sound
    if (!window.audioContext) {
        try {
            window.audioContext = new (window.AudioContext || window.webkitAudioContext)();
        } catch(e) {
            console.log('Web Audio API not supported');
        }
    }

    // --- 3. SETTINGS & STATE --- 
    // --- USERNAME SYSTEM ---
    window.playerUsername = localStorage.getItem('wealthSimulatorUsername');

    function setUsername(name) {
        if (!name || name.trim() === "") return false;
        window.playerUsername = name.trim();
        localStorage.setItem('wealthSimulatorUsername', window.playerUsername);
        if (socket && socket.connected) {
            socket.emit("joinGame", { username: window.playerUsername });
        }
        return true;
    }

    function showUsernamePrompt() {
        if (document.getElementById('username-dialog')) return;
        const overlay = document.createElement('div');
        overlay.id = 'username-overlay';
        overlay.style.cssText = `position:fixed; top:0; left:0; width:100%; height:100%; background:rgba(0,0,0,0.9); z-index:20000; display:flex; justify-content:center; align-items:center;`;
        document.body.appendChild(overlay);
        const dialog = document.createElement('div');
        dialog.id = 'username-dialog';
        dialog.style.cssText = `background:linear-gradient(145deg, #1a1a1a, #000); color:white; padding:40px; border-radius:15px; border:2px solid #00ff00; text-align:center; font-family:sans-serif; width:350px; box-shadow:0 0 30px rgba(0,255,0,0.3);`;
        dialog.innerHTML = `
            <h2 style="color:#00ff00; margin-top:0; letter-spacing:2px;">IDENTITY VERIFICATION</h2>
            <p style="color:#aaa; font-size:14px;">Enter your callsign for world identification:</p>
            <input type="text" id="username-input" maxlength="12" placeholder="USERNAME..." style="width:80%; padding:12px; background:#000; color:#0f0; border:1px solid #333; border-radius:5px; margin:20px 0; text-align:center; font-size:20px; font-family:monospace; outline:none; border-bottom:2px solid #0f0;">
            <br>
            <button id="username-submit" style="padding:15px 40px; background:#008800; color:white; border:none; border-radius:5px; cursor:pointer; font-weight:bold; font-size:16px; transition:0.2s; box-shadow:0 4px #004400;">DEPLOY TO WORLD</button>
        `;
        overlay.appendChild(dialog);
        document.getElementById('username-submit').onclick = () => {
            const input = document.getElementById('username-input').value;
            if (setUsername(input)) {
                overlay.remove();
            } else {
                alert("Identity rejected. Please enter a valid username.");
            }
        };
    }

    let settings = { 
        v: 3, 
        solidChance: 0.04, 
        diamondChance: 1/800, 
        tycoonChance: 1/600, 
        bombChance: 0.015,
        orbChance: 1/400,
        healingChance: 1/450,
        treeChance: 1/100,
        maxHealth: 5,
        voidChance: 1/4000,
        whiteHoleChance: 1/5000,
        orbReward: 2,
        diamondChance: 1/1200, // 50% rarer
        portalChance: 1/2500, // Rarer portals
        brickStructureChance: 0.002, 
        godMode: false, 
        phase: false, 
        manualCash: 0,
        isCashGrab: false,
        movementMode: 'free', // 'free' or 'grid'
        clearWorld: false,
        showGrid: false,
        lowDetail: false
    };
    
    // Data persistence functions
    function saveGameData() {
        const data = {
            orbs_balance: window.orbs_balance || 0,
            user_diamond_balance: window.user_diamond_balance || 0,
            purchased_weapons: window.purchased_weapons || {},
            peashooter_level: window.peashooter_level || 0,
            laser_level: window.laser_level || 0,
            vulcan_level: window.vulcan_level || 0,
            vulcanUpgradeCost: window.vulcanUpgradeCost || 1000,
            player_weapon: (window.player_weapon === 'rocketLauncher' ? null : window.player_weapon) || null,
            playerShield: window.playerShield || 0,
            shieldEndTime: window.shieldEndTime || 0,
            speedBoost: window.speedBoost || false,
            speedBoostEndTime: window.speedBoostEndTime || 0,
            orbMagnet: window.orbMagnet || false,
            orbMagnetEndTime: window.orbMagnetEndTime || 0,
            respawnPoint: window.respawnPoint || { x: 17.5, y: 17.5 },
            inventory: window.inventory,
            purchased_special_blocks: window.purchased_special_blocks || { portal: false, void: false, whitehole: false },
            lowDetail: settings.lowDetail || false,
            
            // Main game balances and statistics
            user_fund_balance: window.user_fund_balance || 0,
            user_savings_balance: window.user_savings_balance || 0,
            user_tycoon_score: window.user_tycoon_score || 0,
            user_free_spins_balance: window.user_free_spins_balance || 0,
            user_super_spins_balance: window.user_super_spins_balance || 0,
            user_mega_spins_balance: window.user_mega_spins_balance || 0,
            user_ultra_spins_balance: window.user_ultra_spins_balance || 0,
            user_divine_spins_balance: window.user_divine_spins_balance || 0,
            user_cosmic_spins_balance: window.user_cosmic_spins_balance || 0,
            user_trivia_high_score: window.user_trivia_high_score || 0,
            total_cash_farms_income: window.total_cash_farms_income || 0,
            total_boards_completed: window.total_boards_completed || 0,
            total_slots_revealed: window.total_slots_revealed || 0,
            total_farm_click_count: window.total_farm_click_count || 0,
            total_cash_farm_income_count: window.total_cash_farm_income_count || 0,
            task_9_completion_status: window.task_9_completion_status || false,
            total_tasks_completed: window.total_tasks_completed || 0,
            total_income_upgrades_count: window.total_income_upgrades_count || 0,
            user_trivia_attempts: window.user_trivia_attempts || 0,
            user_trivia_match_cash_won_total: window.user_trivia_match_cash_won_total || 0,
            user_loan_debt: window.user_loan_debt || 0,
            user_loan_interest: window.user_loan_interest || 0,
            total_upgrades_income: window.total_upgrades_income || 0
        };
        localStorage.setItem('wealthSimulatorData', JSON.stringify(data));
    }
    
    function loadGameData() {
        const data = localStorage.getItem('wealthSimulatorData');
        if (data) {
            const parsed = JSON.parse(data);
            window.orbs_balance = parsed.orbs_balance || 0;
            window.user_diamond_balance = parsed.user_diamond_balance || 0;
            window.purchased_weapons = parsed.purchased_weapons || {};
            window.peashooter_level = parsed.peashooter_level || 0;
            window.laser_level = parsed.laser_level || 0;
            window.vulcan_level = parsed.vulcan_level || 0;
            window.vulcanUpgradeCost = parsed.vulcanUpgradeCost || 1000;
            window.player_weapon = parsed.player_weapon || null;
            if (window.player_weapon === 'rocketLauncher') window.player_weapon = null;
            window.playerShield = parsed.playerShield || 0;
            window.shieldEndTime = parsed.shieldEndTime || 0;
            window.speedBoost = parsed.speedBoost || false;
            window.speedBoostEndTime = parsed.speedBoostEndTime || 0;
            window.orbMagnet = parsed.orbMagnet || false;
            window.orbMagnetEndTime = parsed.orbMagnetEndTime || 0;
            window.respawnPoint = parsed.respawnPoint || { x: 17.5, y: 17.5 };
            if (parsed.inventory) {
                for (let key in window.inventory) {
                    if (parsed.inventory[key] !== undefined) {
                        window.inventory[key] = parsed.inventory[key] || 0;
                    }
                }
            }
            window.purchased_special_blocks = parsed.purchased_special_blocks || { portal: false, void: false, whitehole: false };
            settings.lowDetail = parsed.lowDetail || false;
            
            // Load main game balances and statistics
            window.user_fund_balance = parsed.user_fund_balance || 0;
            window.user_savings_balance = parsed.user_savings_balance || 0;
            window.user_tycoon_score = parsed.user_tycoon_score || 0;
            window.user_free_spins_balance = parsed.user_free_spins_balance || 0;
            window.user_super_spins_balance = parsed.user_super_spins_balance || 0;
            window.user_mega_spins_balance = parsed.user_mega_spins_balance || 0;
            window.user_ultra_spins_balance = parsed.user_ultra_spins_balance || 0;
            window.user_divine_spins_balance = parsed.user_divine_spins_balance || 0;
            window.user_cosmic_spins_balance = parsed.user_cosmic_spins_balance || 0;
            window.user_trivia_high_score = parsed.user_trivia_high_score || 0;
            window.total_cash_farms_income = parsed.total_cash_farms_income || 0;
            window.total_boards_completed = parsed.total_boards_completed || 0;
            window.total_slots_revealed = parsed.total_slots_revealed || 0;
            window.total_farm_click_count = parsed.total_farm_click_count || 0;
            window.total_cash_farm_income_count = parsed.total_cash_farm_income_count || 0;
            window.task_9_completion_status = parsed.task_9_completion_status || false;
            window.total_tasks_completed = parsed.total_tasks_completed || 0;
            window.total_income_upgrades_count = parsed.total_income_upgrades_count || 0;
            window.user_trivia_attempts = parsed.user_trivia_attempts || 0;
            window.user_trivia_match_cash_won_total = parsed.user_trivia_match_cash_won_total || 0;
            window.user_loan_debt = parsed.user_loan_debt || 0;
            window.user_loan_interest = parsed.user_loan_interest || 0;
            window.total_upgrades_income = parsed.total_upgrades_income || 0;
        }
    }
    
    // Load saved data
    loadGameData();
    
    // Update all UI displays after loading data
    if (typeof updateAllDisplays === 'function') {
        updateAllDisplays();
    }
    updateInventoryUI();
    
    // Auto-save every 1 second
    setInterval(() => {
        saveGameData();
        // Also save to server every 5 seconds
        if (window.autoSaveCounter === undefined) window.autoSaveCounter = 0;
        window.autoSaveCounter++;
        if (window.autoSaveCounter % 5 === 0) {
            savePlayerProgressToServer();
        }
    }, 1000);
    
    let gameActive = true;
    let playerOpacity = 1;
    let gameOverTriggered = false; // Prevent repeated game over calls
    let respawnAfterBomb = false; // Track if respawning after bomb hit
    let x_pos = 1250 * 35 + 17.5; // Aligned with lobby spawn portal
    let y_pos = 511 * 35 + 17.5;
    let targetX = x_pos;
    let targetY = y_pos;
    let cameraX = 0;
    let cameraY = 0;

    // --- 4. UI CONSTRUCTION (ADMIN TERMINAL) ---
    const oldPanel = document.getElementById("game-admin-panel");
    if (oldPanel) oldPanel.remove();

    const adminPanelHTML = `
        <div id="game-admin-panel" tabindex="-1" style="position:absolute; top:5px; right:5px; background:rgba(20,20,20,0.7); color:white; padding:10px; border-radius:10px; font-family:monospace; z-index:1000; font-size:10px; width:180px; max-height:50vh; border: 1px solid #fbff00; box-shadow: 0 4px 15px rgba(0,0,0,0.5); overflow-y: auto; cursor: move; backdrop-filter: blur(5px);">
            <div id="admin-close-x" style="position:absolute; top:8px; right:12px; cursor:pointer; color:#ff4444; font-weight:bold; font-size:18px;">×</div>
            <h4 style="margin-top:0; color:#ffdd00; text-align:center; letter-spacing:2px; text-transform:uppercase; border-bottom:1px solid #333; padding-bottom:10px; margin-bottom:15px; pointer-events: none;">System Terminal</h4>
            <div id="admin-content-wrapper" style="display:none; padding-top:10px;">
                <div style="margin-bottom:12px; display:flex; justify-content:space-between; align-items:center; background:#222; padding:10px; border-radius:8px; border:1px solid #444;">
                    <label style="color:#0f0; font-weight:bold;">BOMB IMMUNITY</label>
                    <input type="checkbox" id="input-god" style="width:18px; height:18px; cursor:pointer;">
                </div>
                <div style="margin-bottom:12px; display:flex; justify-content:space-between; align-items:center; background:#222; padding:10px; border-radius:8px; border:1px solid #444;">
                    <label style="color:#00ffff; font-weight:bold;">PHASE (NOCLIP)</label>
                    <input type="checkbox" id="input-phase" style="width:18px; height:18px; cursor:pointer;">
                </div>
                <div style="margin-bottom:12px; display:flex; justify-content:space-between; align-items:center; background:#1a1a1a; padding:10px; border-radius:8px; border:1px solid #00ffff;">
                    <label style="color:#00ffff; font-weight:bold;">CLEAR WORLD (HIDE BLOCKS)</label>
                    <input type="checkbox" id="input-clear-world" style="width:18px; height:18px; cursor:pointer;">
                </div>

                <div style="margin-bottom:12px;">
                    <label style="color:#aaa;">Object Size</label>
                    <input type="number" id="num-size" value="8" style="width:45px; float:right; background:#000; color:#0f0; border:1px solid #333; border-radius:3px;">
                    <input type="range" id="input-size" min="5" max="80" value="8" style="width:100%; cursor:pointer; accent-color:#00ff00;">
                </div>
                <div style="margin-bottom:12px;">
                    <label style="color:#aaa;">Object Velocity</label>
                    <input type="number" id="num-v" value="6" style="width:45px; float:right; background:#000; color:#0f0; border:1px solid #333; border-radius:3px;">
                    <input type="range" id="input-v" min="5" max="30" value="6" style="width:100%; cursor:pointer; accent-color:#ffdd00;">
                </div>
                <div style="margin-bottom:12px;">
                    <label style="color:#aaa;">Solid Density (%)</label>
                    <input type="number" id="num-solid" value="4" style="width:45px; float:right; background:#000; color:#0f0; border:1px solid #333; border-radius:3px;">
                    <input type="range" id="input-solid" min="0" max="30" value="4" style="width:100%; cursor:pointer; accent-color:#ff4444;">
                </div>
                <div style="margin-bottom:12px;">
                    <label style="color:#aaa;">Diamond Odds (1:X)</label>
                    <input type="number" id="num-diamond" value="800" style="width:55px; float:right; background:#000; color:#0f0; border:1px solid #333; border-radius:3px;">
                    <input type="range" id="input-diamond" min="2" max="1000" value="800" style="width:100%; cursor:pointer;">
                </div>
                <div style="margin-bottom:12px;">
                    <label style="color:#aaa;">Tycoon Odds (1:X)</label>
                    <input type="number" id="num-tycoon" value="600" style="width:55px; float:right; background:#000; color:#0f0; border:1px solid #333; border-radius:3px;">
                    <input type="range" id="input-tycoon" min="2" max="1000" value="600" style="width:100%; cursor:pointer;">
                </div>
                <div style="margin-bottom:12px;">
                    <label style="color:#aaa;">Bomb Density (%)</label>
                    <input type="number" id="num-bomb" value="1.5" style="width:45px; float:right; background:#000; color:#0f0; border:1px solid #333; border-radius:3px;">
                    <input type="range" id="input-bomb" min="0" max="20" value="1.5" style="width:100%; cursor:pointer; accent-color:#ff0000;">
                </div>
                <div style="margin-bottom:12px;">
                    <label style="color:#aaa;">Orb Odds (1:X)</label>
                    <input type="number" id="num-orb" value="400" style="width:55px; float:right; background:#000; color:#0f0; border:1px solid #333; border-radius:3px;">
                    <input type="range" id="input-orb" min="2" max="1000" value="400" style="width:100%; cursor:pointer;">
                </div>
                <div style="margin-bottom: 12px;">
                    <label style="color:#aaa;">Heal Odds (1:X)</label>
                    <input type="number" id="num-heal-prob" value="450" style="width:55px; float:right; background:#000; color:#0f0; border:1px solid #333; border-radius:3px;">
                </div>
                <div style="margin-bottom: 12px;">
                    <label style="color:#aaa;">Void Odds (1:X)</label>
                    <input type="number" id="num-void-prob" value="1500" style="width:55px; float:right; background:#000; color:#0f0; border:1px solid #333; border-radius:3px;">
                </div>
                <div style="margin-bottom: 12px;">
                    <label style="color:#aaa;">White Hole Odds (1:X)</label>
                    <input type="number" id="num-whitehole-prob" value="2000" style="width:55px; float:right; background:#000; color:#0f0; border:1px solid #333; border-radius:3px;">
                </div>
                <div style="margin-bottom: 12px;">
                    <label style="color:#aaa;">Max Health (Hearts)</label>
                    <input type="number" id="num-max-health" value="5" min="1" max="10" style="width:45px; float:right; background:#000; color:#0f0; border:1px solid #333; border-radius:3px;">
                    <input type="range" id="input-max-health" min="1" max="10" value="5" style="width:100%; cursor:pointer; accent-color:#ff0000;">
                </div>
                <div style="margin-bottom:12px;">
                    <label style="color:#aaa;">Orb Reward Amount</label>
                    <input type="number" id="num-orb-reward" value="2" style="width:45px; float:right; background:#000; color:#0f0; border:1px solid #333; border-radius:3px;">
                    <input type="range" id="input-orb-reward" min="1" max="10" value="2" style="width:100%; cursor:pointer; accent-color:#00ffff;">
                </div>
                <div style="margin-bottom:12px;">
                    <label style="color:#aaa;">Peashooter Fire Rate</label>
                    <input type="number" id="num-peashooter-rate" value="3" style="width:45px; float:right; background:#000; color:#0f0; border:1px solid #333; border-radius:3px;">
                    <input type="range" id="input-peashooter-rate" min="1" max="10" value="3" step="0.5" style="width:100%; cursor:pointer; accent-color:#00ff00;">
                </div>
                <div style="margin-bottom:12px;">
                    <label style="color:#aaa;">Vulcan Fire Rate</label>
                    <input type="number" id="num-vulcan-rate" value="15" style="width:45px; float:right; background:#000; color:#0f0; border:1px solid #333; border-radius:3px;">
                    <input type="range" id="input-vulcan-rate" min="5" max="40" value="15" step="1" style="width:100%; cursor:pointer; accent-color:#ffff00;">
                </div>
                <div style="margin-bottom:12px;">
                    <label style="color:#aaa;">Laser Gun Power Multiplier</label>
                    <input type="number" id="num-laser-power" value="1" style="width:45px; float:right; background:#000; color:#0f0; border:1px solid #333; border-radius:3px;" step="0.1" min="0.1" max="5">
                    <input type="range" id="input-laser-power" min="0.1" max="5" value="1" step="0.1" style="width:100%; cursor:pointer; accent-color:#ff0000;">
                </div>
                <div style="margin-bottom:15px;">
                    <label style="color:#aaa;">Manual Cash ($)</label>
                    <input type="number" id="num-manual-cash" value="0" step="0.1" style="width:55px; float:right; background:#000; color:#0f0; border:1px solid #333; border-radius:3px;">
                </div>
                <div style="margin-bottom:12px;">
                    <label style="color:#aaa;">Portal Block Probability (1 in X)</label>
                    <input type="number" id="num-portal-prob" value="2500" style="width:55px; float:right; background:#000; color:#0f0; border:1px solid #333; border-radius:3px;">
                </div>
                <div style="margin-bottom:12px;">
                    <label style="color:#aaa;">Structure Density (%)</label>
                    <input type="number" id="num-brick-chance" value="0.2" step="0.01" style="width:55px; float:right; background:#000; color:#0f0; border:1px solid #333; border-radius:3px;">
                    <input type="range" id="input-brick-chance" min="0" max="5" value="0.2" step="0.01" style="width:100%; cursor:pointer; accent-color:#ff00ff;">
                </div>
                <div style="margin-bottom:12px; background:#1a3a1a; padding:8px; border-radius:6px; border:1px solid #0a6f0a;">
                    <label style="color:#0f0; font-weight:bold;">Orbs to Grant</label>
                    <input type="number" id="num-manual-orbs" value="100" min="1" max="99999" style="width:70px; float:right; background:#000; color:#0f0; border:1px solid #333; border-radius:3px; padding:4px;">
                </div>
                <button id="cash-grab-btn" style="width:100%; padding:10px; background:linear-gradient(#ffd700, #b8860b); border:none; color:black; font-weight:bold; cursor:pointer; border-radius:6px; margin-bottom:8px; box-shadow: 0 4px #666;">CASH GRAB MODE</button>
                <button id="grant-peashooter-btn" style="width:100%; padding:10px; background:linear-gradient(#00ff00, #008800); border:none; color:white; font-weight:bold; cursor:pointer; border-radius:6px; margin-bottom:8px;">GRANT PEASHOOTER</button>
                <button id="grant-laser-btn" style="width:100%; padding:10px; background:linear-gradient(#ff0000, #880000); border:none; color:white; font-weight:bold; cursor:pointer; border-radius:6px; margin-bottom:8px;">GRANT LASER</button>
                <button id="grant-vulcan-btn" style="width:100%; padding:10px; background:linear-gradient(#ffff00, #888800); border:none; color:black; font-weight:bold; cursor:pointer; border-radius:6px; margin-bottom:8px;">GRANT VULCAN MINIGUN</button>
                <button id="grant-orbs-btn" style="width:100%; padding:10px; background:linear-gradient(#28a745, #20c997); border:none; color:white; font-weight:bold; cursor:pointer; border-radius:6px; margin-bottom:8px;">GRANT ORBS</button>
                <button id="clear-server-data-btn" style="width:100%; padding:10px; background:linear-gradient(#ff4444, #880000); border:none; color:white; font-weight:bold; cursor:pointer; border-radius:6px; margin-bottom:8px; border: 1px solid #ffaaaa; font-size: 9px;">WIPE SERVER STORAGE</button>
                <button id="toggle-maintenance-btn" style="width:100%; padding:10px; background:linear-gradient(#6c757d, #343a40); border:none; color:white; font-weight:bold; cursor:pointer; border-radius:6px; margin-bottom:8px; border: 1px solid #adb5bd; font-size: 10px;">MAINTENANCE MODE</button>
                <button id="apply-settings" style="width:100%; padding:10px; background:#28a745; border:none; color:white; font-weight:bold; cursor:pointer; border-radius:6px; margin-bottom:8px;">DEPLOY CHANGES</button>
                
                <div style="margin-bottom:15px; background:#1a1a2e; padding:10px; border-radius:8px; border:2px solid #0066ff;">
                    <h5 style="margin:0 0 10px 0; color:#0066ff; text-align:center; font-size:11px; letter-spacing:1px; text-transform:uppercase;">Item Grant System</h5>
                    <div style="margin-bottom:8px;">
                        <label style="color:#00ffff; font-size:10px;">ITEM TYPE</label>
                        <select id="grant-item-select" style="width:100%; background:#000; color:#0f0; border:1px solid #333; border-radius:3px; padding:5px; margin-top:3px; font-family:monospace;">
                            <option value="orbs_balance">Orbs</option>
                            <option value="solid">Solid</option>
                            <option value="stone">Stone</option>
                            <option value="brick">Brick</option>
                            <option value="wood">Wood</option>
                            <option value="plank">Plank</option>
                            <option value="portal">Portal</option>
                            <option value="void">Void</option>
                            <option value="whitehole">White Hole</option>
                            <option value="ladder">Ladder</option>
                            <option value="stick">Stick</option>
                            <option value="cash">Cash Block</option>
                            <option value="door">Door</option>
                            <option value="chest">Chest</option>
                            <option value="torch">Torch</option>
                            <option value="campfire">Campfire</option>
                            <option value="leaf">Leaf</option>
                            <option value="window">Window</option>
                            <option value="trapdoor">Trapdoor</option>
                        </select>
                    </div>
                    <div style="margin-bottom:8px;">
                        <label style="color:#00ffff; font-size:10px;">QUANTITY</label>
                        <input type="number" id="grant-item-qty" value="10" min="1" max="99999" style="width:100%; background:#000; color:#0f0; border:1px solid #333; border-radius:3px; padding:5px; margin-top:3px; font-family:monospace;">
                    </div>
                    <div style="margin-bottom:8px;">
                        <label style="color:#00ffff; font-size:10px;">TARGET PLAYER (leave empty for self)</label>
                        <input type="text" id="grant-target-player" placeholder="Player name" style="width:100%; background:#000; color:#0f0; border:1px solid #333; border-radius:3px; padding:5px; margin-top:3px; font-family:monospace; font-size:9px;">
                    </div>
                    <button id="grant-item-btn" style="width:100%; padding:8px; background:linear-gradient(#0066ff, #003f99); border:none; color:white; font-weight:bold; cursor:pointer; border-radius:6px; margin-bottom:8px; font-size:9px;">GRANT ITEM</button>
                </div>
                
                <button id="default-settings" style="width:100%; padding:8px; background:#444; border:none; color:#ccc; font-weight:bold; cursor:pointer; border-radius:6px;">FACTORY RESET</button>
            </div>
            <hr id="admin-separator" style="border:0; border-top:1px solid #333; margin:15px 0; display:none;">
            <button id="admin-access-btn" style="width:100%; padding:10px; background:linear-gradient(#444, #222); border:1px solid #555; color:white; cursor:pointer; border-radius:6px; font-weight:bold;">UNLOCK ADMIN</button>
        </div>
    `;
    document.body.insertAdjacentHTML('beforeend', adminPanelHTML);
    
    function makeDraggable(el) {
        let pos1 = 0, pos2 = 0, pos3 = 0, pos4 = 0;
        el.onmousedown = (e) => {
            if (e.target.tagName === "INPUT" || e.target.tagName === "BUTTON" || e.target.type === "range" || e.target.tagName === "SELECT" || e.target.tagName === "OPTION") return;
            e.preventDefault();
            
            // Get initial positions - use getBoundingClientRect for accuracy
            const rect = el.getBoundingClientRect();
            pos1 = e.clientX - rect.left;  // Mouse x within element
            pos2 = e.clientY - rect.top;   // Mouse y within element
            pos3 = e.clientX;              // Global mouse x
            pos4 = e.clientY;              // Global mouse y
            
            document.onmouseup = () => { 
                document.onmouseup = null; 
                document.onmousemove = null; 
            };
            
            document.onmousemove = (e) => {
                e.preventDefault();
                
                // Calculate delta movement
                const deltaX = e.clientX - pos3;
                const deltaY = e.clientY - pos4;
                
                // Apply movement to current position
                const currentTop = parseInt(el.style.top || el.offsetTop) || 0;
                const currentLeft = parseInt(el.style.left || el.offsetLeft) || 0;
                
                el.style.top = (currentTop + deltaY) + "px";
                el.style.left = (currentLeft + deltaX) + "px";
                el.style.right = "auto";
                el.style.bottom = "auto";
                
                // Update tracking positions
                pos3 = e.clientX;
                pos4 = e.clientY;
            };
        };
    }
    
    const adminPanelEl = document.getElementById("game-admin-panel");
    if (adminPanelEl) makeDraggable(adminPanelEl);

    const shopHTML = `
        <div id="shop-panel" tabindex="-1" style="position:absolute; top:0; left:0; width:500px; height:520px; background:linear-gradient(145deg, #1a1a1a, #0a0a0a); color:white; padding:20px; border-radius:12px; font-family:monospace; z-index:999999; font-size:14px; border: 2px solid #00ffff; box-shadow: 0 0 30px rgba(0,255,255,0.3); visibility:hidden; overflow-y:auto; cursor: move;">
            <div id="shop-close-x" style="position:absolute; top:8px; right:12px; cursor:pointer; color:#ff4444; font-weight:bold; font-size:18px;">×</div>
            <h4 style="margin-top:0; color:#00ffff; text-align:center; letter-spacing:2px; text-transform:uppercase; border-bottom:1px solid #00ffff; padding-bottom:10px;">EQUIPMENT DEPOT</h4>
            <div style="text-align:center; margin:15px 0; color:#0f0; font-weight:bold; font-size:16px; background:rgba(0,255,0,0.1); padding:5px; border-radius:5px;">ORBS: <span id="shop-orbs-display">0</span> | 💎: <span id="shop-diamonds-display">0</span></div>
            <div style="display: grid; grid-template-columns: repeat(3, 1fr); gap: 10px; margin-top: 15px; margin-bottom: 20px;">
                <div class="shop-item" id="peashooter-item" style="background:#222; padding:10px; border-radius:8px; text-align:center; border:1px solid #444; cursor:pointer; transition:0.2s;"><span style="font-size:20px;">🔫</span><br>Peashooter<br><span style="color:#0f0;">500 O</span></div>
                <div class="shop-item" id="vulcan-minigun-item" style="background:#222; padding:10px; border-radius:8px; text-align:center; border:1px solid #444; cursor:pointer; transition:0.2s;"><span style="font-size:20px;">🔫💥</span><br>Vulcan<br><span style="color:#0f0;">5000 O</span></div>
                <div class="shop-item" id="laser-gun-item" style="background:#222; padding:10px; border-radius:8px; text-align:center; border:1px solid #444; cursor:pointer; transition:0.2s;"><span style="font-size:20px;">⚡🔴</span><br>Laser Gun<br><span style="color:#0f0;">1000 O</span></div>
                <div class="shop-item" id="shield-item" style="background:#222; padding:10px; border-radius:8px; text-align:center; border:1px solid #444; cursor:pointer; transition:0.2s;"><span style="font-size:20px;">🛡️</span><br>Shield x5<br><span style="color:#0f0;">750 O</span></div>
                <div class="shop-item" id="speed-boost-item" style="background:#222; padding:10px; border-radius:8px; text-align:center; border:1px solid #444; cursor:pointer; transition:0.2s;"><span style="font-size:20px;">💨</span><br>Boost<br><span style="color:#0f0;">300 O</span></div>
                <div class="shop-item" id="orb-magnet-item" style="background:#222; padding:10px; border-radius:8px; text-align:center; border:1px solid #444; cursor:pointer; transition:0.2s;"><span style="font-size:20px;">🧲</span><br>Magnet<br><span style="color:#0f0;">600 O</span></div>
                <div class="shop-item" id="health-pack-item" style="background:#222; padding:10px; border-radius:8px; text-align:center; border:1px solid #444; cursor:pointer; transition:0.2s;"><span style="font-size:20px;">❤️</span><br>Heal<br><span style="color:#0f0;">400 O</span></div>
                <div class="shop-item" id="grenade-item" style="background:#222; padding:10px; border-radius:8px; text-align:center; border:1px solid #444; cursor:pointer; transition:0.2s;"><span style="font-size:20px;">💣</span><br>Grenade<br><span style="color:#0f0;">800 O</span></div>
                <div class="shop-item" style="background:#333; padding:10px; border-radius:8px; text-align:center; border:1px solid #555; cursor:pointer;"><span style="font-size:20px;">🚀</span><br>Coming Soon</div>
            </div>
            <h4 style="color:#00ffaa; text-align:center; letter-spacing:2px; text-transform:uppercase; border-bottom:1px solid #333; padding-bottom:10px;">Upgrades</h4>
            <div id="upgrades-container" style="display: grid; grid-template-columns: repeat(3, 1fr); gap: 10px; margin-top: 15px;">
            </div>
        </div>
    `;
    const canvasPanel = document.getElementById('canvas-game-panel');
    canvasPanel.insertAdjacentHTML('beforeend', shopHTML);
    const shopPanelEl = document.getElementById("shop-panel");
    if (shopPanelEl) makeDraggable(shopPanelEl);

    const arsenalHTML = `
        <div id="arsenal-panel" tabindex="-1" style="position:absolute; top:0; left:0; width:400px; height:400px; background:linear-gradient(145deg, #111, #000); color:white; padding:20px; border-radius:12px; font-family:monospace; z-index:999999; font-size:14px; border: 2px solid #ffdd00; box-shadow: 0 0 30px rgba(255,221,0,0.3); display:none; cursor: move;">
            <div id="arsenal-close-x" style="position:absolute; top:8px; right:12px; cursor:pointer; color:#ff4444; font-weight:bold; font-size:18px;">×</div>
            <h4 style="margin-top:0; color:#ffdd00; text-align:center; letter-spacing:2px; text-transform:uppercase; border-bottom:1px solid #ffdd00; padding-bottom:10px;">WEAPON CACHE</h4>
            <div style="text-align:center; margin:15px 0; color:#00ffff; font-weight:bold; font-size:14px; background:rgba(0,255,255,0.1); padding:5px; border-radius:5px;">ACTIVE: <span id="current-weapon-display">None</span></div>
            <div id="arsenal-weapons-list" style="max-height:250px; overflow-y:auto;">
            </div>
        </div>
    `;
    canvasPanel.insertAdjacentHTML('beforeend', arsenalHTML);
    const arsenalPanelEl = document.getElementById("arsenal-panel");
    if (arsenalPanelEl) makeDraggable(arsenalPanelEl);

    const notificationPanelHTML = `
        <div id="custom-notification-panel" style="position:fixed; top:20px; left:50%; transform:translateX(-50%); background:rgba(0,0,0,0.9); border:2px solid #00ffff; color:white; padding:15px 25px; border-radius:10px; font-family:monospace; z-index:50000000; display:none; backdrop-filter:blur(8px); box-shadow:0 0 25px rgba(0,255,255,0.4); text-align:center; min-width:300px; max-width:80%; animation: fadeInOut 4s forwards;">
            <div id="notification-icon" style="font-size:24px; margin-bottom:10px;"></div>
            <div id="notification-message" style="font-size:14px; font-weight:bold; line-height:1.4;"></div>
        </div>
        <style>
            @keyframes fadeInOut {
                0% { opacity: 0; transform: translateX(-50%) translateY(-20px); }
                10% { opacity: 1; transform: translateX(-50%) translateY(0); }
                90% { opacity: 1; transform: translateX(-50%) translateY(0); }
                100% { opacity: 0; transform: translateX(-50%) translateY(-20px); }
            }
            .notification-error { border-color: #ff4444 !important; box-shadow:0 0 25px rgba(255,68,68,0.4) !important; }
            .notification-success { border-color: #00ff00 !important; box-shadow:0 0 25px rgba(0,255,0,0.4) !important; }
            .notification-warning { border-color: #ffcc00 !important; box-shadow:0 0 25px rgba(255,204,0,0.4) !important; }
            .notification-info { border-color: #00ffff !important; box-shadow:0 0 25px rgba(0,255,255,0.4) !important; }
            .notification-icon-error { color: #ff4444; }
            .notification-icon-success { color: #00ff00; }
            .notification-icon-warning { color: #ffcc00; }
            .notification-icon-info { color: #00ffff; }
        </style>
    `;
    canvasPanel.insertAdjacentHTML('beforeend', notificationPanelHTML);

    let notificationHideTimeout = null;
    function showNotification(message, type = 'info', icon = '') {
        const panel = document.getElementById('custom-notification-panel');
        const msgDiv = document.getElementById('notification-message');
        const iconDiv = document.getElementById('notification-icon');

        if (notificationHideTimeout) clearTimeout(notificationHideTimeout);

        panel.className = ''; // Reset classes
        panel.classList.add(`notification-${type}`);
        iconDiv.className = `notification-icon-${type}`;
        iconDiv.innerHTML = icon || (type === 'error' ? '❌' : type === 'success' ? '✅' : type === 'warning' ? '⚠️' : 'ℹ️');
        msgDiv.textContent = message;
        panel.style.display = 'block';
        panel.style.animation = 'none'; // Reset animation
        void panel.offsetWidth; // Trigger reflow
        panel.style.animation = ''; // Restart animation

        notificationHideTimeout = setTimeout(() => {
            panel.style.display = 'none';
            notificationHideTimeout = null;
        }, 4000); // Matches the CSS animation duration to free GPU resources
    }

    const modsHTML = `
        <div id="mods-panel" tabindex="-1" style="position:absolute; top:50px; left:50px; width:300px; background:linear-gradient(145deg, #1a1a1a, #050505); color:white; padding:20px; border-radius:12px; font-family:monospace; z-index:999999; font-size:13px; border: 2px solid #ff00ff; box-shadow: 0 0 25px rgba(255,0,255,0.3); display:none; cursor: move;">
            <div id="mods-close-x" style="position:absolute; top:8px; right:12px; cursor:pointer; color:#ff4444; font-weight:bold; font-size:18px;">×</div>
            <h4 style="margin-top:0; color:#ff00ff; text-align:center; letter-spacing:1px; text-transform:uppercase; border-bottom:1px solid #ff00ff; padding-bottom:10px;">Experimental Mods</h4>
            <div style="margin-top:15px; display:flex; flex-direction:column; gap:10px;">
                <div style="display:flex; justify-content:space-between; align-items:center; background:#222; padding:10px; border-radius:8px; border:1px solid #444;">
                    <label style="color:#ff00ff; font-weight:bold;">INVERT MOVEMENT</label>
                    <input type="checkbox" id="mod-invert-move" style="width:18px; height:18px; cursor:pointer;">
                </div>
                <div style="display:flex; justify-content:space-between; align-items:center; background:#222; padding:10px; border-radius:8px; border:1px solid #444;">
                    <label style="color:#ff00ff; font-weight:bold;">LOW GRAVITY (SINGULARITIES)</label>
                    <input type="checkbox" id="mod-low-grav" style="width:18px; height:18px; cursor:pointer;">
                </div>
            </div>
        </div>
    `;
    canvas_panel.insertAdjacentHTML('beforeend', modsHTML);
    const modsPanelEl = document.getElementById("mods-panel");
    if (modsPanelEl) makeDraggable(modsPanelEl);

    const infoHTML = `
        <div id="info-panel" tabindex="-1" style="position:absolute; top:50px; left:50px; width:320px; background:linear-gradient(145deg, #111, #000); color:white; padding:20px; border-radius:12px; font-family:monospace; z-index:999999; font-size:12px; border: 2px solid #00ffff; box-shadow: 0 0 25px rgba(0,255,255,0.3); display:none; cursor: move;">
            <div id="info-close-x" style="position:absolute; top:8px; right:12px; cursor:pointer; color:#ff4444; font-weight:bold; font-size:18px;">×</div>
            <h4 style="margin-top:0; color:#00ffff; text-align:center; letter-spacing:1px; text-transform:uppercase; border-bottom:1px solid #00ffff; padding-bottom:10px;">System Manual</h4>
            <div style="margin-top:15px; line-height:1.6;">
                <p><b style="color:#0f0;">WASD / ARROWS</b> - Navigation</p>
                <p><b style="color:#0f0;">SPACE / RIGHT-CLICK</b> - Primary Weapon</p>
                <p><b style="color:#0f0;">P / L / V / G</b> - Quick Weapon Select</p>
                <p><b style="color:#0f0;">CLICK CANVAS</b> - Build / Interact</p>
                <p style="border-top:1px solid #333; padding-top:10px; color:#aaa;">Wealth Simulator [2.5] - BETA v4.8</p>
            </div>
        </div>
    `;
    canvas_panel.insertAdjacentHTML('beforeend', infoHTML);
    const infoPanelEl = document.getElementById("info-panel");
    if (infoPanelEl) makeDraggable(infoPanelEl);

    // --- ASSET TRANSFER SYSTEM UI ---
    const transferHTML = `
        <div id="transfer-panel" tabindex="-1" style="position:absolute; top:50px; left:50px; width:360px; background:linear-gradient(145deg, #111, #000); color:white; padding:20px; border-radius:12px; font-family:monospace; z-index:1000000; font-size:13px; border: 2px solid #00ffff; box-shadow: 0 0 30px rgba(0,255,255,0.3); display:none; cursor: move; max-height: 90vh; overflow-y: auto; scrollbar-width: thin;">
            <div id="transfer-close-x" style="position:absolute; top:8px; right:12px; cursor:pointer; color:#ff4444; font-weight:bold; font-size:18px;">×</div>
            <h4 style="margin-top:0; color:#00ffff; text-align:center; letter-spacing:1px; text-transform:uppercase; border-bottom:1px solid #333; padding-bottom:10px;">Safe Transfer Protocol</h4>
            
            <div style="margin-top:15px;">
                <label style="color:#aaa; font-size:10px;">SELECT RECIPIENT</label>
                <select id="transfer-target-select" style="width:100%; padding:10px; background:#000; color:#0f0; border:1px solid #333; border-radius:6px; margin-top:5px; outline:none; font-family:monospace;"></select>
            </div>

            <div style="margin-top:15px;">
                <label style="color:#aaa; font-size:10px;">ASSET CLASS</label>
                <select id="transfer-asset-type" style="width:100%; padding:10px; background:#000; color:#0f0; border:1px solid #333; border-radius:6px; margin-top:5px; outline:none; font-family:monospace;">
                    <option value="user_fund_balance">CASH ($)</option>
                    <option value="user_savings_balance">SAVINGS ($)</option>
                    <option value="orbs_balance">ORBS</option>
                    <option value="user_diamond_balance">DIAMONDS</option>
                    <option value="user_tycoon_score">TYCOON PTS</option>
                    <option value="user_trivia_attempts">TRIVIA ATTEMPTS</option>
                    <option value="user_free_spins_balance">FREE SPINS</option>
                    <option value="user_super_spins_balance">SUPER SPINS</option>
                    <option value="user_mega_spins_balance">MEGA SPINS</option>
                    <option value="user_ultra_spins_balance">ULTRA SPINS</option>
                    <option value="user_divine_spins_balance">DIVINE SPINS</option>
                    <option value="user_cosmic_spins_balance">COSMIC SPINS</option>
                </select>
            </div>

            <div style="margin-top:15px;">
                <div style="display:flex; justify-content:space-between; align-items:center;">
                    <label style="color:#aaa; font-size:10px;">TRANSFER AMOUNT</label>
                    <span id="transfer-max-label" style="color:#666; font-size:9px;">MAX: 0</span>
                </div>
                <input type="range" id="transfer-amount-slider" min="0" max="100" value="0" style="width:100%; margin-top:10px; accent-color:#00ffff;">
                <input type="number" id="transfer-amount-input" value="0" style="width:100%; padding:10px; background:#000; color:#0f0; border:1px solid #333; border-radius:6px; margin-top:10px; box-sizing:border-box; outline:none; font-family:monospace;">
            </div>

            <button id="send-transfer-btn" style="width:100%; margin-top:20px; padding:15px; background:#00ffff; color:#000; border:none; border-radius:6px; font-weight:bold; cursor:pointer; font-size:12px; letter-spacing:1px;">AUTHORIZE TRANSFER</button>
            
            <div style="margin-top:20px; border-top:1px solid #333; padding-top:15px;">
                <label style="color:#aaa; font-size:10px; display:block; margin-bottom:8px; letter-spacing:1px; font-weight:bold;">PROTOCOL LOGS (HISTORY)</label>
                <div id="transfer-history-log" style="height:150px; overflow-y:auto; background:rgba(0,0,0,0.3); border-radius:6px; border:1px solid #222; padding:10px; font-size:9px; scrollbar-width:thin; scrollbar-color: #00ffff #000;">
                    <div style="color:#555; text-align:center; margin-top:60px;">NO DATA RECORDED</div>
                </div>
            </div>
        </div>

        <div id="receive-notification-panel" style="position:fixed; top:20px; right:20px; width:300px; background:rgba(0,255,255,0.1); border:2px solid #00ffff; color:white; padding:20px; border-radius:12px; font-family:monospace; z-index:20000000; display:none; backdrop-filter:blur(10px); box-shadow:0 0 30px rgba(0,255,255,0.4); animation: slideIn 0.5s;">
            <h4 style="margin:0; color:#00ffff; text-align:center;">INCOMING PACKAGE</h4>
            <div id="receive-msg-body" style="margin-top:15px; text-align:center; font-size:12px;"></div>
            <button id="close-receive-btn" style="width:100%; margin-top:15px; padding:8px; background:#00ffff; color:#000; border:none; border-radius:4px; font-weight:bold; cursor:pointer;">ACKNOWLEDGE</button>
        </div>
    `;
    document.body.insertAdjacentHTML('beforeend', transferHTML);
    const transferPanelEl = document.getElementById("transfer-panel");
    if (transferPanelEl) makeDraggable(transferPanelEl);

    let updateTransferTimeout = null;
    const updateTransferUI = () => {
        // Debounce to prevent rapid repeated calls
        if (updateTransferTimeout) clearTimeout(updateTransferTimeout);
        updateTransferTimeout = setTimeout(() => {
            const select = document.getElementById('transfer-target-select');
            select.innerHTML = '';
            let found = false;
            if (typeof remotePlayers !== 'undefined') {
                Object.values(remotePlayers).forEach(p => {
                    if (p.id && p.id !== socket.id) {
                        found = true;
                        const opt = document.createElement('option');
                        opt.value = p.id;
                        opt.textContent = (p.name || `Guest_${p.id.slice(-4)}`).toUpperCase();
                        select.appendChild(opt);
                    }
                });
            }
            if (!found) select.innerHTML = '<option value="">NO PLAYERS DETECTED</option>';
            
            const typeSelect = document.getElementById('transfer-asset-type');
            Array.from(typeSelect.options).forEach(opt => {
                const key = opt.value;
                const bal = window[key] || 0;
                const isCash = key.includes('fund') || key.includes('savings');
                const cleanName = key.replace(/_/g, ' ').replace('user ', '').replace(' balance', '').toUpperCase();
                const formattedBal = Math.floor(bal).toLocaleString();
                opt.textContent = isCash ? `${cleanName} [$${formattedBal}]` : `${cleanName} [${formattedBal}]`;
            });

            const max = window[typeSelect.value] || 0;
            document.getElementById('transfer-max-label').textContent = `AVAILABLE: ${Math.floor(max).toLocaleString()}`;
            document.getElementById('transfer-amount-slider').max = max;
        }, 30);
    };

    document.getElementById('transfer-asset-type').onchange = updateTransferUI;
    document.getElementById('transfer-amount-slider').oninput = (e) => {
        document.getElementById('transfer-amount-input').value = Math.floor(e.target.value);
    };
    document.getElementById('transfer-amount-input').oninput = (e) => {
        document.getElementById('transfer-amount-slider').value = e.target.value;
    };

    const addTradeHistory = (direction, name, rawType, amount) => {
        const log = document.getElementById('transfer-history-log');
        if (!log) return;
        
        if (log.innerHTML.includes('NO DATA RECORDED')) log.innerHTML = '';
        
        const entry = document.createElement('div');
        const color = direction === 'SENT' ? '#ff4444' : '#00ffff';
        const isCash = rawType.includes('fund') || rawType.includes('savings');
        const typeLabel = rawType.replace(/_/g, ' ').replace('user ', '').replace(' balance', '').toUpperCase();
        const amountDisplay = isCash ? `$${amount.toLocaleString()}` : amount;
        
        entry.style.cssText = `margin-bottom:10px; padding-bottom:8px; border-bottom:1px solid rgba(255,255,255,0.05); line-height:1.4; animation: fadeIn 0.3s;`;
        entry.innerHTML = `
            <div style="display:flex; justify-content:space-between; align-items:center;">
                <span style="color:${color}; font-weight:900; letter-spacing:1px;">[${direction}]</span>
                <span style="color:#555; font-size:8px;">${new Date().toLocaleTimeString()}</span>
            </div>
            <div style="margin-top:3px;">
                <span style="color:#888;">${direction === 'SENT' ? 'TARGET:' : 'SENDER:'}</span> <b style="color:#fff; text-transform:uppercase;">${name}</b>
            </div>
            <div style="margin-top:2px; color:#0f0; font-weight:bold;">
                PACKAGE: ${amountDisplay} ${typeLabel}
            </div>
        `;
        log.prepend(entry);
    };

    document.getElementById('send-transfer-btn').onclick = () => {
        const targetId = document.getElementById('transfer-target-select').value;
        const type = document.getElementById('transfer-asset-type').value;
        const amount = parseFloat(document.getElementById('transfer-amount-input').value) || 0;
        
        if (!targetId) return alert("Select a recipient.");
        if (amount <= 0 || amount > (window[type] || 0)) return alert("Invalid amount.");
        
        if (confirm(`Authorize transfer of ${amount} to ${document.getElementById('transfer-target-select').selectedOptions[0].text}?`)) {
            window[type] -= amount;
            socket.emit("transferAssets", { targetId, type, amount, senderName: window.playerUsername });
            addTradeHistory('SENT', document.getElementById('transfer-target-select').selectedOptions[0].text, type, amount);
            alert("Asset departure successful.");
            transferPanelEl.style.display = 'none';
            
            // Defer expensive updates to avoid INP lag
            if (typeof requestIdleCallback !== 'undefined') {
                requestIdleCallback(() => {
                    saveGameData();
                    if (typeof updateAllDisplays === 'function') updateAllDisplays();
                });
            } else {
                setTimeout(() => {
                    saveGameData();
                    if (typeof updateAllDisplays === 'function') updateAllDisplays();
                }, 0);
            }
        }
    };

    document.getElementById('transfer-close-x').onclick = () => transferPanelEl.style.display = 'none';
    document.getElementById('close-receive-btn').onclick = () => document.getElementById('receive-notification-panel').style.display = 'none';

    const setupTransferMenu = () => {
        const gameMenu = document.getElementById('game-menu-panel');
        if (gameMenu && !document.getElementById('transfer-menu-btn')) {
            const transOpt = document.createElement('div');
            transOpt.id = 'transfer-menu-btn';
            transOpt.className = 'menu-btn menu-transfer-btn';
            transOpt.innerHTML = `<div class="menu-icon">💸</div><div class="menu-label">TRANSFER</div>`;
            transOpt.onclick = () => {
                transferPanelEl.style.display = 'block';
                transferPanelEl.scrollIntoView({ behavior: 'smooth', block: 'start' });
                transferPanelEl.focus();
                updateTransferUI();
            };
            gameMenu.appendChild(transOpt);
        }
    };

    socket.on("receiveAssets", (data) => {
        const { senderName, type, amount } = data;
        window[type] = (window[type] || 0) + amount;
        saveGameData();
        
        // Defer expensive display update to avoid INP lag
        if (typeof requestIdleCallback !== 'undefined') {
            requestIdleCallback(() => {
                if (typeof updateAllDisplays === 'function') updateAllDisplays();
            });
        } else {
            setTimeout(() => {
                if (typeof updateAllDisplays === 'function') updateAllDisplays();
            }, 0);
        }
        
        addTradeHistory('RECEIVED', senderName, type, amount);
        
        const notify = document.getElementById('receive-notification-panel');
        const isCash = type.includes('fund') || type.includes('savings');
        const cleanType = type.replace(/_/g, ' ').replace('user ', '').replace(' balance', '').toUpperCase();
        const amountDisplay = isCash ? `$${amount.toLocaleString()}` : amount;

        document.getElementById('receive-msg-body').innerHTML = `<b style="color:#0f0;">${senderName}</b> sent you<br><b style="color:#00ffff; font-size:18px;">${amountDisplay} ${cleanType} RECEIVED</b>`;
        notify.style.display = 'block';
        playEchoPopSound();
    });

    const buildHTML = `
        <div id="build-panel" tabindex="-1" style="position:absolute; top:50px; left:50px; width:340px; background:linear-gradient(145deg, #111, #000); color:white; padding:20px; border-radius:12px; font-family:monospace; z-index:999999; font-size:13px; border: 2px solid #ffa500; box-shadow: 0 0 30px rgba(0,0,0,0.8); display:none; cursor: move; max-height: 85vh; overflow-y: auto; scrollbar-width: thin;">
            <div id="build-close-x" style="position:absolute; top:8px; right:12px; cursor:pointer; color:#ff4444; font-weight:bold; font-size:18px;">×</div>
            <h4 style="margin-top:0; color:#ffa500; text-align:center; letter-spacing:1px; text-transform:uppercase; border-bottom:1px solid #ffa500; padding-bottom:10px;">Construction Manifest</h4>
            <p style="font-size:9px; color:#666; text-align:center; margin-bottom:15px;">SELECT RESOURCE MODULE AND CLICK CANVAS TO DEPLOY</p>
            
            <div style="background:rgba(0,255,255,0.05); padding:10px; border-radius:8px; border:1px solid rgba(0,255,255,0.2); margin-bottom:15px;">
                <h4 style="margin:0 0 8px 0; color:#00ffff; font-size:10px; letter-spacing:1px; text-transform:uppercase;">Painting Protocol</h4>
                <div style="display:flex; align-items:center; gap:10px;">
                    <input type="color" id="paint-color-picker" value="#8b3a3a" style="width:40px; height:40px; border:none; background:none; cursor:pointer;">
                    <div class="build-slot tool-slot" data-type="paint" style="flex:1; background:#222; height:40px; border-radius:4px; border:1px solid #00ffff; cursor:pointer; display:flex; align-items:center; justify-content:center; font-size:18px;">💠 <span style="font-size:9px; margin-left:5px; color:#00ffff;">ORB PAINT [10 O]</span></div>
                </div>
            </div>

            <div style="background:rgba(0,255,0,0.05); padding:10px; border-radius:8px; border:1px solid rgba(0,255,0,0.2); margin-bottom:15px;">
                <h4 style="margin:0 0 8px 0; color:#00ff00; font-size:10px; letter-spacing:1px; text-transform:uppercase;">Demolition Logic</h4>
                <div class="build-slot tool-slot" data-type="hammer" style="background:linear-gradient(145deg, #333, #111); height:45px; border-radius:6px; border:1px solid #00ff00; cursor:pointer; display:flex; align-items:center; justify-content:center; font-size:20px; position:relative;">
                    🔨 <div style="position:absolute; bottom:2px; right:5px; font-size:10px; color:#0f0; display:flex; align-items:center;">
                        500 <img src="Images/orbs-balance-icon.png" width="12" height="12" style="margin-left:3px;">
                    </div>
                    <span style="position:absolute; left:10px; font-size:9px; color:#aaa; font-weight:bold;">HAMMER</span>
                </div>
            </div>
            <div style="display: grid; grid-template-columns: repeat(3, 1fr); gap: 15px 8px; margin-bottom: 20px; background:rgba(255,255,255,0.02); padding:10px; border-radius:8px;">
                <h4 style="grid-column: span 3; margin:0 0 5px 0; color:#00ffff; font-size:10px; letter-spacing:1px; text-transform:uppercase; border-bottom:1px solid rgba(0,255,255,0.2); padding-bottom:5px;">Structural Components</h4>
                <div style="text-align:center;">
                    <div style="font-size:9px; color:#aaa; margin-bottom:2px; text-transform:uppercase;">Torch</div>
                    <div class="build-slot" data-type="torch" style="background:#222; height:50px; border-radius:4px; border:1px solid #555; cursor:pointer; display:flex; align-items:center; justify-content:center; font-size:20px;">🔦</div>
                </div>
                <div style="text-align:center;">
                    <div style="font-size:9px; color:#aaa; margin-bottom:2px; text-transform:uppercase;">Campfire</div>
                    <div class="build-slot" data-type="campfire" style="background:#222; height:50px; border-radius:4px; border:1px solid #555; cursor:pointer; display:flex; align-items:center; justify-content:center; font-size:20px;">🔥</div>
                </div>
                <div style="text-align:center;">
                    <div style="font-size:9px; color:#aaa; margin-bottom:2px; text-transform:uppercase;">Normal</div>
                    <div class="build-slot" data-type="cash" style="background:linear-gradient(145deg, #f0f0f0 0%, hsl(125, 30%, 35%) 30%, hsl(125, 30%, 35%) 70%, #000 100%); height:50px; border-radius:4px; border:1px solid #555; cursor:pointer; display:flex; align-items:center; justify-content:center; font-size:20px;">🌈</div>
                </div>
                <div style="text-align:center;">
                    <div style="font-size:9px; color:#aaa; margin-bottom:2px; text-transform:uppercase;">Wall</div>
                    <div class="build-slot" data-type="solid" style="background:linear-gradient(145deg, #3a3a3a 0%, #252525 50%, #111 100%); height:50px; border-radius:4px; border:1px solid #f00; cursor:pointer; display:flex; align-items:center; justify-content:center; font-size:20px; color:rgba(255,0,0,0.7); font-weight:bold;">✖</div>
                </div>
                <div style="text-align:center;">
                    <div style="font-size:9px; color:#aaa; margin-bottom:2px; text-transform:uppercase;">Stone</div>
                    <div class="build-slot" data-type="stone" style="background:linear-gradient(145deg, #999 0%, #777 50%, #555 100%); height:50px; border-radius:4px; border:1px solid #888; cursor:pointer; display:flex; align-items:center; justify-content:center; font-size:20px;">🪨</div>
                </div>
                <div style="text-align:center;">
                    <div style="font-size:9px; color:#aaa; margin-bottom:2px; text-transform:uppercase;">Wood</div>
                    <div class="build-slot" data-type="wood" style="background:linear-gradient(145deg, #8b4513 0%, #5d2906 100%); height:50px; border-radius:4px; border:1px solid #3d1a04; cursor:pointer; display:flex; align-items:center; justify-content:center; font-size:20px;">🪵</div>
                </div>
                <div style="text-align:center;">
                    <div style="font-size:9px; color:#aaa; margin-bottom:2px; text-transform:uppercase;">Brick</div>
                    <div class="build-slot" data-type="brick" style="background:#8b3a3a; height:50px; border-radius:4px; border:1px solid #555; cursor:pointer; display:flex; align-items:center; justify-content:center; font-size:20px;">🧱</div>
                </div>
                <div style="text-align:center;">
                    <div style="font-size:9px; color:#aaa; margin-bottom:2px; text-transform:uppercase;">Plank</div>
                    <div class="build-slot" data-type="plank" style="background:#deb887; height:50px; border-radius:4px; border:1px solid #555; cursor:pointer; display:flex; align-items:center; justify-content:center; font-size:20px;">📏</div>
                </div>
                <div style="text-align:center;">
                    <div style="font-size:9px; color:#aaa; margin-bottom:2px; text-transform:uppercase;">Window</div>
                    <div class="build-slot" data-type="window" style="background:#87ceeb; height:50px; border-radius:4px; border:1px solid #00ffff; cursor:pointer; display:flex; align-items:center; justify-content:center; font-size:20px;">🪟</div>
                </div>
                <div style="text-align:center;">
                    <div style="font-size:9px; color:#aaa; margin-bottom:2px; text-transform:uppercase;">Door</div>
                    <div class="build-slot" data-type="door" style="background:#8b4513; height:50px; border-radius:4px; border:1px solid #555; cursor:pointer; display:flex; align-items:center; justify-content:center; font-size:20px;">🚪</div>
                </div>
                <div style="text-align:center;">
                    <div style="font-size:9px; color:#aaa; margin-bottom:2px; text-transform:uppercase;">Chest</div>
                    <div class="build-slot" data-type="chest" style="background:#8b4513; height:50px; border-radius:4px; border:1px solid #ffd700; cursor:pointer; display:flex; align-items:center; justify-content:center; font-size:20px;">🧰</div>
                </div>
                <div style="text-align:center;">
                    <div style="font-size:9px; color:#aaa; margin-bottom:2px; text-transform:uppercase;">Trapdoor</div>
                    <div class="build-slot" data-type="trapdoor" style="background:#6b4423; height:50px; border-radius:4px; border:1px solid #8b5a3c; cursor:pointer; display:flex; align-items:center; justify-content:center; font-size:20px;">🪤</div>
                </div>
                <div style="text-align:center;">
                    <div style="font-size:9px; color:#aaa; margin-bottom:2px; text-transform:uppercase;">Ladder</div>
                    <div class="build-slot" data-type="ladder" style="background:#4a2511; height:50px; border-radius:4px; border:1px solid #8b4513; cursor:pointer; display:flex; align-items:center; justify-content:center; font-size:20px;">🪜</div>
                </div>
                <div style="text-align:center;">
                    <div style="font-size:9px; color:#aaa; margin-bottom:2px; text-transform:uppercase;">Stick</div>
                    <div class="build-slot" data-type="stick" style="background:#3a2a1a; height:50px; border-radius:4px; border:1px solid #555; cursor:pointer; display:flex; align-items:center; justify-content:center; font-size:20px;">🥢</div>
                </div>
            </div>
            <div style="display: grid; grid-template-columns: repeat(3, 1fr); gap: 15px 8px; margin-bottom: 20px; background:rgba(255,0,255,0.03); padding:10px; border-radius:8px;">
                <h4 style="grid-column: span 3; margin:0 0 5px 0; color:#ff00ff; font-size:10px; letter-spacing:1px; text-transform:uppercase; border-bottom:1px solid rgba(255,0,255,0.2); padding-bottom:5px;">Quantum Anomalies</h4>
                <div style="text-align:center;">
                    <div style="font-size:9px; color:#aaa; margin-bottom:2px; text-transform:uppercase;">Portal</div>
                    <div class="build-slot" data-type="portal" style="background:radial-gradient(circle, #ffffff 0%, #ff00ff 30%, #800080 60%, #000000 100%); height:50px; border-radius:4px; border:1px solid #ff00ff; cursor:pointer; display:flex; align-items:center; justify-content:center; font-size:20px; position:relative;">🌀<div class="price-tag" style="position:absolute; bottom:-12px; font-size:8px; color:#0f0; width:100%; text-align:center;">1000 O</div></div>
                </div>
                <div style="text-align:center;">
                    <div style="font-size:9px; color:#aaa; margin-bottom:2px; text-transform:uppercase;">Void</div>
                    <div class="build-slot" data-type="void" style="background:#000; height:50px; border-radius:4px; border:1px solid #8000ff; cursor:pointer; display:flex; align-items:center; justify-content:center; font-size:20px; position:relative;">🕳️<div class="price-tag" style="position:absolute; bottom:-12px; font-size:8px; color:#0f0; width:100%; text-align:center;">1500 O</div></div>
                </div>
                <div style="text-align:center;">
                    <div style="font-size:9px; color:#aaa; margin-bottom:2px; text-transform:uppercase;">White Hole</div>
                    <div class="build-slot" data-type="whitehole" style="background:#fff; height:50px; border-radius:4px; border:1px solid #00ffff; cursor:pointer; display:flex; align-items:center; justify-content:center; font-size:20px; position:relative;">⚪<div class="price-tag" style="position:absolute; bottom:-12px; font-size:8px; color:#0f0; width:100%; text-align:center;">500 O</div></div>
                </div>
            </div>

            <div style="display: grid; grid-template-columns: repeat(2, 1fr); gap: 10px; background:rgba(255,200,0,0.03); padding:10px; border-radius:8px;">
                <h4 style="grid-column: span 2; margin:0 0 5px 0; color:#ffcc00; font-size:10px; letter-spacing:1px; text-transform:uppercase; border-bottom:1px solid rgba(255,200,0,0.2); padding-bottom:5px;">Interior Fixtures</h4>
                <div style="text-align:center;">
                    <div style="font-size:9px; color:#aaa; margin-bottom:2px; text-transform:uppercase;">Chair (5)</div>
                    <div class="build-slot" data-type="chair" style="background:#222; height:45px; border-radius:4px; border:1px solid #555; cursor:pointer; display:flex; align-items:center; justify-content:center; font-size:20px;">🪑</div>
                </div>
                <div style="text-align:center;">
                    <div style="font-size:9px; color:#aaa; margin-bottom:2px; text-transform:uppercase;">Table (8)</div>
                    <div class="build-slot" data-type="table" style="background:#222; height:45px; border-radius:4px; border:1px solid #555; cursor:pointer; display:flex; align-items:center; justify-content:center; font-size:20px;">🗄️</div>
                </div>
            </div>
            <button id="clear-build-selection" style="width:100%; margin-top:20px; padding:10px; background:#333; color:#aaa; border:1px solid #444; border-radius:6px; cursor:pointer; font-weight:bold; font-size:10px;">ABORT CONSTRUCTION</button>
        </div>
    `;
    canvasPanel.insertAdjacentHTML('beforeend', buildHTML);

    const chestUIHTML = `
        <div id="chest-panel" tabindex="-1" style="position:absolute; top:50%; left:50%; transform:translate(-50%,-50%); width:380px; background:rgba(15,15,15,0.98); border:2px solid #ffd700; border-radius:12px; padding:20px; z-index:1000000; display:none; font-family:monospace; box-shadow: 0 0 40px rgba(0,0,0,0.9); backdrop-filter:blur(10px); cursor: move;">
            <div id="chest-close-x" style="position:absolute; top:8px; right:12px; cursor:pointer; color:#ff4444; font-weight:bold; font-size:18px;">×</div>
            <h4 id="chest-title" style="margin:0 0 15px 0; color:#ffd700; text-align:center; letter-spacing:2px; text-transform:uppercase; border-bottom:1px solid #ffd700; padding-bottom:10px; display:flex; justify-content:space-between; align-items:center;">
                <span style="flex:1;">STORAGE CHEST</span>
                <button id="view-inv-btn" style="background:#666; color:#fff; border:1px solid #ffd700; padding:4px 8px; font-size:9px; border-radius:4px; cursor:pointer;">📦 INVENTORY</button>
            </h4>
            <div id="chest-slots" style="display: grid; grid-template-columns: repeat(5, 1fr); gap: 10px; margin-bottom: 15px;"></div>
            <div style="display:grid; grid-template-columns: repeat(3, 1fr); gap:10px;">
                <button id="take-all-btn" style="padding:10px 5px; background:#ffd700; color:#000; border:none; border-radius:6px; font-weight:bold; cursor:pointer; font-size:10px; transition:0.2s;">TAKE ALL</button>
                <button id="reclaim-chest-btn" style="padding:10px 5px; background:linear-gradient(#ff4444, #880000); color:#fff; border:1px solid #fff; border-radius:6px; font-weight:bold; cursor:pointer; font-size:10px;">RECLAIM</button>
                <button id="close-chest-btn" style="padding:10px 5px; background:#444; color:#fff; border:1px solid #666; border-radius:6px; font-weight:bold; cursor:pointer; font-size:10px;">CLOSE</button>
            </div>
        </div>
        <div id="inventory-panel" tabindex="-1" style="position:absolute; top:50%; left:50%; transform:translate(-50%,-50%); width:380px; background:rgba(15,15,15,0.98); border:2px solid #00ffff; border-radius:12px; padding:20px; z-index:1000000; display:none; font-family:monospace; box-shadow: 0 0 40px rgba(0,0,0,0.9); backdrop-filter:blur(10px); cursor: move;">
            <div id="inventory-close-x" style="position:absolute; top:8px; right:12px; cursor:pointer; color:#ff4444; font-weight:bold; font-size:18px;">×</div>
            <h4 id="inventory-title" style="margin:0 0 15px 0; color:#00ffff; text-align:center; letter-spacing:2px; text-transform:uppercase; border-bottom:1px solid #00ffff; padding-bottom:10px;">
                PLAYER INVENTORY
            </h4>
            <div id="inventory-slots" style="display: grid; grid-template-columns: repeat(5, 1fr); gap: 10px; margin-bottom: 15px; max-height:300px; overflow-y:auto;"></div>
            <button id="close-inv-btn" style="width:100%; padding:12px; background:#444; color:#fff; border:1px solid #666; border-radius:6px; font-weight:bold; cursor:pointer; font-size:11px;">CLOSE</button>
        </div>
    `;
    canvasPanel.insertAdjacentHTML('beforeend', chestUIHTML);
    const chestPanelEl = document.getElementById("chest-panel");
    const inventoryPanelEl = document.getElementById("inventory-panel");
    
    if (chestPanelEl) {
        makeDraggable(chestPanelEl);
        document.getElementById('chest-close-x').onclick = () => { chestPanelEl.style.display = 'none'; window.currentChestBlock = null; };
        document.getElementById('close-chest-btn').onclick = () => { chestPanelEl.style.display = 'none'; window.currentChestBlock = null; };
        document.getElementById('view-inv-btn').onclick = () => { chestPanelEl.style.display = 'none'; inventoryPanelEl.style.display = 'block'; updateInventoryPanelUI(); };
        
        document.getElementById('reclaim-chest-btn').onclick = () => {
            if (!window.currentChestBlock) return;
            const block = window.currentChestBlock;
            
            if (confirm("RECLAIM PROTOCOL: This will return the chest and ALL its contents to your inventory. Proceed?")) {
                // 1. Loot everything into inventory/balance
                if (block.items) {
                    block.items.forEach((item) => {
                        if (item) {
                            if (item.type === 'cash') window.user_fund_balance += item.amount;
                            else if (item.type === 'orb') window.orbs_balance += item.amount;
                            else window.inventory[item.type] = (window.inventory[item.type] || 0) + item.amount;
                        }
                    });
                }

                // 2. Return the chest itself
                window.inventory.chest = (window.inventory.chest || 0) + 1;

                // 3. Destroy the block in world and server
                deadBlocks.add(block.id);
                if (socket && socket.connected) socket.emit("blockDestroyed", block.id);
                blocks_storage = blocks_storage.filter(b => b.id !== block.id);

                playEchoPopSound();
                chestPanelEl.style.display = 'none';
                window.currentChestBlock = null;
                updateAllResourceDisplays();
                saveGameData();
            }
        };

        document.getElementById('take-all-btn').onclick = () => {
            if (!window.currentChestBlock || !window.currentChestBlock.items) return;
            const block = window.currentChestBlock;
            let looted = false;
            block.items.forEach((item, idx) => {
                if (item) {
                    if (item.type === 'cash') window.user_fund_balance += item.amount;
                    else if (item.type === 'orb') window.orbs_balance += item.amount;
                    else window.inventory[item.type] = (window.inventory[item.type] || 0) + item.amount;
                    block.items[idx] = null;
                    looted = true;
                }
            });
            if (looted) {
                playOrbSound();
                document.getElementById('shop-orbs-display').textContent = window.orbs_balance;
                updateChestUI(block);
                saveGameData();
                if (socket && socket.connected) socket.emit("blockUpdate", { id: block.id, items: block.items });
                chestPanelEl.style.display = 'none';
            }
        };
    }
    
    if (inventoryPanelEl) {
        makeDraggable(inventoryPanelEl);
        document.getElementById('inventory-close-x').onclick = () => { inventoryPanelEl.style.display = 'none'; };
        document.getElementById('close-inv-btn').onclick = () => { inventoryPanelEl.style.display = 'none'; };
    
    // Hide transfer button - only show player inventory
    const transferBtn = document.getElementById('transfer-menu-btn');
    if (transferBtn) transferBtn.style.display = 'none';
    }

    function getChestLoot(gx, gy) {
        const lootSeed = getNoise(gx + 5000, gy + 5000);
        const items = new Array(10).fill(null);
        const lootCount = Math.floor(lootSeed * 4) + 1;
        for(let i=0; i<lootCount; i++) {
            const itemSeed = getNoise(gx + 5000 + i, gy + 5000 + i);
            if (itemSeed < 0.5) items[i] = { type: 'cash', amount: Math.floor(itemSeed * 2 * 100) + 1 };
            else items[i] = { type: 'orb', amount: Math.floor((itemSeed - 0.5) * 2 * 15) + 5 };
        }
        return items;
    }

    function updateChestUI(block) {
        const container = document.getElementById('chest-slots');
        if (!container) return;
        container.innerHTML = '';
        (block.items || new Array(10).fill(null)).forEach((item, idx) => {
            const slot = document.createElement('div');
            slot.style.cssText = "width:55px; height:55px; background:rgba(255,255,255,0.05); border:1px solid #444; border-radius:6px; display:flex; align-items:center; justify-content:center; cursor:pointer; font-size:10px; flex-direction:column; text-align:center; transition:0.1s;";
            
            const iconMap = {
                torch: '🔦', campfire: '🔥', cash: '🌈', solid: '✖', stone: '🪨', brick: '🧱', portal: '🌀', 
                void: '🕳️', whitehole: '⚪', wood: '🪵', leaf: '🍃', chair: '🪑', table: '🗄️', 
                plank: '📏', window: '🪟', door: '🚪', orb: '💠', chest: '🧰', ladder: '🪜', stick: '🥢'
            };

            if (item) {
                const icon = iconMap[item.type] || '📦';
                const label = item.type === 'cash' ? `$${item.amount}` : (item.type === 'orb' ? `${item.amount} O` : `${item.amount}x`);
                slot.innerHTML = `<span style="font-size:18px;">${icon}</span><span style="color:#0f0; font-weight:bold;">${label}</span>`;
                slot.onclick = () => showTransferDialog({ type: item.type, amount: item.amount, index: idx }, 'chest', 'inventory', block.id);
            }
            container.appendChild(slot);
        });
    }

    function lootSlot(block, idx) {
        // Integrated into showTransferDialog
    }

    // Debounce updateInventoryPanelUI to prevent excessive DOM rebuilds - INP optimization
    let updateInventoryTimeout = null;
    function updateInventoryPanelUI() {
        if (updateInventoryTimeout) clearTimeout(updateInventoryTimeout);
        updateInventoryTimeout = setTimeout(() => {
            const panel = document.getElementById('inventory-panel');
            if (!panel || panel.style.display === 'none') return;

            const container = document.getElementById('inventory-slots');
            if (!container) return;
            
            const invItems = window.inventory || {};
            const iconMap = {
                torch: '🔦', campfire: '🔥', cash: '🌈', solid: '✖️', stone: '🪨', brick: '🧱', portal: '🟣',
                void: '⚫', whitehole: '⚪', wood: '🪵', leaf: '🍃', chair: '🪑', table: '🗄️',
                plank: '📏', window: '🪟', door: '🚪', orb: '💠', chest: '🧰', ladder: '🪜', stick: '🥢'
            };
            
            // Use DocumentFragment to batch DOM updates (single reflow/repaint)
            const fragment = document.createDocumentFragment();
            Object.entries(invItems).forEach(([type, count]) => {
                if (count <= 0) return;
                const slot = document.createElement('div');
                slot.style.cssText = "width:50px; height:50px; background:rgba(0,255,255,0.1); border:1px solid #00ffff; border-radius:6px; display:flex; align-items:center; justify-content:center; cursor:pointer; font-size:9px; flex-direction:column; text-align:center; transition:0.2s; position:relative;";
                slot.onmouseover = () => slot.style.background = 'rgba(0,255,255,0.3)';
                slot.onmouseout = () => slot.style.background = 'rgba(0,255,255,0.1)';
                const icon = iconMap[type] || '📦';
                slot.innerHTML = `<span style="font-size:22px;">${icon}</span><span style="color:#00ffff; font-weight:bold; font-size:9px; margin-top:2px;">${count}x</span>`;
                slot.onclick = () => showTransferDialog({ type: type }, 'inventory', 'chest');
                fragment.appendChild(slot);
            });
            
            // Single DOM update using fragment
            container.innerHTML = '';
            container.appendChild(fragment);
        }, 50); // 50ms debounce to coalesce rapid updates
    }

    function moveToChest(itemType) {
        // Integrated into showTransferDialog
    }

    const buildPanelEl = document.getElementById("build-panel");
    if (buildPanelEl) makeDraggable(buildPanelEl);

    // --- WORLD PANEL CONSTRUCTION ---
    const worldPanelHTML = `
        <div id="world-panel" tabindex="-1" style="position:absolute; top:50px; left:50px; width:350px; background:linear-gradient(145deg, #0a1a0a, #000); color:white; padding:20px; border-radius:12px; font-family:monospace; z-index:999999; font-size:13px; border: 2px solid #00ff00; box-shadow: 0 0 25px rgba(0,255,0,0.3); display:none; cursor: move; user-select:none; text-align:center; max-height:85vh; overflow-y:auto;">
            <div id="world-close-x" style="position:absolute; top:8px; right:12px; cursor:pointer; color:#ff4444; font-weight:bold; font-size:18px;">×</div>
            <h4 style="margin-top:0; color:#00ff00; text-align:center; letter-spacing:1px; text-transform:uppercase; border-bottom:1px solid #00ff00; padding-bottom:10px;">Multiverse Navigator</h4>
            
            <div style="background:rgba(0,0,0,0.5); padding:15px; border-radius:8px; border:1px solid #333; margin-bottom:15px;">
                <div style="font-size:10px; color:#aaa; margin-bottom:5px;">CURRENT SEED</div>
                <div id="active-seed-val" style="color:#0f0; font-size:18px; font-weight:bold; letter-spacing:2px;">1337</div>
            </div>

            <div id="visited-private-worlds-section" style="margin-bottom:15px; background:rgba(80,0,80,0.2); border:1px solid #ff00ff; border-radius:8px; padding:10px; display:none;">
                <div style="font-size:10px; color:#ff00ff; margin-bottom:8px; font-weight:bold;">VISITED PRIVATE WORLDS</div>
                <div id="visited-private-worlds-container" style="max-height:100px; overflow-y:auto; scrollbar-width:thin;"></div>
            </div>

            <div style="margin-bottom:15px;">
                <label style="display:block; font-size:10px; color:#888; margin-bottom:8px;">WORLD CREATION METHOD</label>
                <div style="display:flex; gap:10px;">
                    <button id="select-random-btn" class="purchase-btn" style="flex:1; padding:10px; font-size:10px;">🎲 RANDOM</button>
                    <button id="select-custom-btn" class="purchase-btn" style="flex:1; padding:10px; font-size:10px;">📝 CUSTOM</button>
                </div>
            </div>

            <div id="world-identity-creator" style="display:none; margin-bottom:15px; animation: fadeIn 0.2s;">
                <div id="custom-seed-input-container" style="display:none; margin-bottom:10px;">
                    <label style="display:block; font-size:9px; color:#888; margin-bottom:4px;">WORLD SEED (NUMBERS)</label>
                    <input type="text" id="new-seed-input" placeholder="NUMBERS ONLY..." style="width:220px; margin: 0 auto; display: block; padding:12px; background:#000; border:1px solid #00ff00; color:#0f0; border-radius:6px; outline:none; text-align:center; font-family:monospace; font-weight:bold;">
                </div>
                <label style="display:block; font-size:9px; color:#888; margin-bottom:4px;">WORLD NAME</label>
                <input type="text" id="new-world-name-input" placeholder="UNIVERSE NAME..." maxlength="15" style="width:220px; margin: 0 auto; display: block; padding:12px; background:#000; border:1px solid #00ff00; color:#0f0; border-radius:6px; outline:none; text-align:center; font-family:monospace;">
                <div id="private-password-container" style="display:none; margin-top:10px;">
                    <label style="display:block; font-size:9px; color:#888; margin-bottom:4px;">SET ACCESS PASSWORD</label>
                    <input type="text" id="new-world-pass-input" placeholder="PASSWORD..." style="width:220px; margin: 0 auto; display: block; padding:12px; background:#000; border:1px solid #ff00ff; color:#f0f; border-radius:6px; outline:none; text-align:center; font-family:monospace;">
                </div>
                
                <label style="display:block; font-size:9px; color:#888; margin:10px 0 4px;">PRIVACY SETTINGS</label>
                <div style="display:flex; gap:5px; justify-content:center;">
                    <button id="set-public-btn" class="purchase-btn" style="flex:1; padding:8px; font-size:9px; background:#008888;">🌐 PUBLIC</button>
                    <button id="set-private-btn" class="purchase-btn" style="flex:1; padding:8px; font-size:9px; background:#444;">🔒 PRIVATE</button>
                </div>
            </div>
            
            <div id="world-size-selector" style="margin-bottom:15px; background:rgba(0,150,255,0.1); border:1px solid #00ffff; border-radius:8px; padding:10px;">
                <label style="display:block; font-size:9px; color:#00ffff; margin-bottom:8px; font-weight:bold;">WORLD SCALE PRESETS</label>
                <div style="display:flex; gap:5px; justify-content:center;">
                    <button id="size-std-btn" class="purchase-btn size-opt" data-w="2500" data-h="1024" style="flex:1; padding:6px; font-size:8px; background:#008888;">STD (2.5K)</button>
                    <button id="size-x1-btn" class="purchase-btn size-opt" data-w="5000" data-h="1024" style="flex:1; padding:6px; font-size:8px; background:#444;">X1 (5K)</button>
                    <button id="size-x2-btn" class="purchase-btn size-opt" data-w="10000" data-h="1024" style="flex:1; padding:6px; font-size:8px; background:#444;">X2 (10K)</button>
                </div>
                <div id="selected-size-label" style="font-size:8px; color:#aaa; margin-top:5px;">CURRENT: 2500 x 1024</div>
            </div>

            <div id="public-worlds-section" style="margin-bottom:15px; background:rgba(0,0,0,0.3); border:1px solid #333; border-radius:8px; padding:10px;">
                <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:8px;">
                    <span style="font-size:10px; color:#00ffff; font-weight:bold;">PUBLIC WORLDS</span>
                    <button id="refresh-public-btn" style="background:#004444; color:#00ffff; border:1px solid #00ffff; padding:2px 8px; border-radius:4px; font-size:9px; cursor:pointer; font-weight:bold; transition:0.2s;">REFRESH</button>
                </div>
                <div id="public-worlds-container" style="max-height:100px; overflow-y:auto;"></div>
            </div>

            <button id="regenerate-world-btn" style="width:100%; padding:12px; background:#222; border:1px solid #444; color:#666; font-weight:bold; cursor:not-allowed; border-radius:6px; margin-bottom:20px; box-shadow: 0 4px #000;" disabled>INITIALIZE GENERATION</button>
            
            <div style="border-top:1px solid #333; padding-top:15px;">
                <label style="display:block; font-size:10px; color:#888; margin-bottom:8px;">SEARCH/JOIN WORLD BY SEED</label>
                <input type="text" id="seed-search-input" placeholder="ENTER SEED NAME..." style="width:100%; padding:12px; background:#000; border:1px solid #444; color:#fff; border-radius:6px; outline:none; box-sizing:border-box; font-family:monospace;">
                <div id="search-password-container" style="display:none; margin-top:10px; animation: fadeIn 0.2s;">
                    <label style="display:block; font-size:9px; color:#888; margin-bottom:4px;">ENTER ACCESS PASSWORD</label>
                    <input type="password" id="join-world-pass-input" placeholder="PASSWORD..." style="width:100%; padding:12px; background:#000; border:1px solid #ff00ff; color:#fff; border-radius:6px; outline:none; box-sizing:border-box; font-family:monospace;">
                </div>
                <div id="seed-search-status" style="margin-top:8px; font-size:11px; font-weight:bold; height:15px;"></div>
                <button id="join-seed-btn" style="width:100%; margin-top:10px; padding:10px; background:#444; color:white; border:none; border-radius:6px; cursor:not-allowed;" disabled>JOIN INSTANCE</button>
            </div>
        </div>
    `;
    canvas_panel.insertAdjacentHTML('beforeend', worldPanelHTML);
    const worldPanelEl = document.getElementById("world-panel");
    if (worldPanelEl) makeDraggable(worldPanelEl);

    document.getElementById('world-close-x').onclick = () => worldPanelEl.style.display = 'none';
    
    const refreshPublicBtn = document.getElementById('refresh-public-btn');
    if (refreshPublicBtn) {
        refreshPublicBtn.onclick = () => {
            refreshPublicBtn.textContent = "SYNCING...";
            socket.emit("requestPublicWorlds");
            setTimeout(() => { refreshPublicBtn.textContent = "REFRESH"; }, 1000);
        };
    }
    
    document.getElementById('set-public-btn').onclick = () => { worldIsPrivate = false; document.getElementById('set-public-btn').style.background = "#008888"; document.getElementById('set-private-btn').style.background = "#444"; document.getElementById('private-password-container').style.display = 'none'; };
    document.getElementById('set-private-btn').onclick = () => { 
        worldIsPrivate = true; document.getElementById('set-private-btn').style.background = "#880000"; document.getElementById('set-public-btn').style.background = "#444"; 
        document.getElementById('private-password-container').style.display = 'block';
        validateCreation();
    };

    document.getElementById('new-world-pass-input').oninput = validateCreation;

    document.getElementById('select-random-btn').onclick = () => {
        chosenMethod = 'random';
        const randSeed = Math.floor(Math.random() * 9999999) + 1;
        document.getElementById('active-seed-val').textContent = randSeed;
        document.getElementById('new-seed-input').value = randSeed; // Store for submission
        
        document.getElementById('world-identity-creator').style.display = 'block';
        document.getElementById('custom-seed-input-container').style.display = 'none';
        
        validateCreation();
        
        document.getElementById('select-random-btn').style.borderColor = "#0f0";
        document.getElementById('select-custom-btn').style.borderColor = "transparent";
    };

    let selectedWidth = 2500;
    let selectedHeight = 2500;

    document.querySelectorAll('.size-opt').forEach(btn => {
        btn.onclick = () => {
            document.querySelectorAll('.size-opt').forEach(b => b.style.background = "#444");
            btn.style.background = "#008888";
            selectedWidth = parseInt(btn.getAttribute('data-w'));
            selectedHeight = 1024;
            document.getElementById('selected-size-label').textContent = `CURRENT: ${selectedWidth} x 1024`;
        };
    });

    document.getElementById('select-custom-btn').onclick = () => {
        chosenMethod = 'custom';
        document.getElementById('active-seed-val').textContent = document.getElementById('new-seed-input').value || "PENDING...";
        document.getElementById('world-identity-creator').style.display = 'block';
        document.getElementById('custom-seed-input-container').style.display = 'block';
        
        validateCreation();

        document.getElementById('select-custom-btn').style.borderColor = "#0f0";
        document.getElementById('select-random-btn').style.borderColor = "transparent";
    };

    document.getElementById('new-seed-input').oninput = (e) => {
        e.target.value = e.target.value.replace(/[^0-9]/g, '');
        // Update seed output in real-time
        document.getElementById('active-seed-val').textContent = e.target.value || "ENTER SEED...";
        validateCreation();
    };

    document.getElementById('regenerate-world-btn').onclick = () => {
        const newSeed = document.getElementById('new-seed-input').value || (Math.floor(Math.random() * 9999999) + 1).toString();
        const worldName = document.getElementById('new-world-name-input').value || "Unnamed World";
        const password = document.getElementById('new-world-pass-input').value || null;
        const playerId = generatePlayerUniqueId(window.playerUsername || 'Player');
        
        // Force lobby dimensions if name/seed matches lobby
        const w = (newSeed === "lobby") ? 2500 : selectedWidth;
        const h = (newSeed === "lobby") ? 1024 : selectedHeight;
        
        // Creation payload includes explicit privacy settings
        secureWorldSwitch({ newSeed, worldName, isPrivate: worldIsPrivate, password, playerId, width: w, height: h });
        worldPanelEl.style.display = 'none';
    };

    function validateJoinInput() {
        const seedInput = document.getElementById('seed-search-input').value.trim();
        const passInput = document.getElementById('join-world-pass-input').value.trim();
        const passContainer = document.getElementById('search-password-container');
        const btn = document.getElementById('join-seed-btn');
        const status = document.getElementById('seed-search-status');
        
        const isPrivateVisible = passContainer.style.display === 'block';
        
        if (seedInput.length >= 3 && (!isPrivateVisible || passInput.length >= 1)) {
            btn.disabled = false;
            btn.style.background = isPrivateVisible ? "#800080" : "#008888";
            btn.style.cursor = "pointer";
        } else {
            btn.disabled = true;
            btn.style.background = "#444";
            btn.style.cursor = "not-allowed";
        }
    }

    document.getElementById('seed-search-input').oninput = (e) => {
        const val = e.target.value.trim();
        const status = document.getElementById('seed-search-status');
        const btn = document.getElementById('join-seed-btn');
        
        document.getElementById('search-password-container').style.display = 'none';
        validateJoinInput();

        if (val.length >= 3) {
            status.style.color = "#ffff00";
            status.textContent = "🔍 SCANNING MULTIVERSE...";
            socket.emit("checkSeed", val);
        }
    };

    document.getElementById('join-world-pass-input').oninput = validateJoinInput;

    document.getElementById('join-seed-btn').onclick = () => {
        const seed = document.getElementById('seed-search-input').value.trim();
        const password = document.getElementById('join-world-pass-input').value.trim();
        const passContainer = document.getElementById('search-password-container');
        const status = document.getElementById('seed-search-status');
        
        // If this is a private world join, password is MANDATORY
        if (passContainer.style.display === 'block') {
            if (!password || password.length === 0) {
                status.style.color = "#ff6666";
                status.textContent = "✖ ERROR: Password is MANDATORY for private worlds";
                return;
            }
        }
        
        if (seed) {
            status.style.color = "#00ff00";
            status.textContent = "✓ AUTHENTICATING ACCESS...";
            document.getElementById('join-world-pass-input').value = ""; // Force re-entry next time
            worldPanelEl.style.display = 'none';
            
            // Defer world switch to prevent INP lag - defer to next frame
            const playerId = generatePlayerUniqueId(window.playerUsername || 'Player');
            requestAnimationFrame(() => {
                secureWorldSwitch({ newSeed: seed, password: password || null, playerId });
            });
        }
    };

    const gameMenuPanel = document.getElementById('game-menu-panel');
    if (gameMenuPanel) {
        const worldOpt = document.createElement('div');
        worldOpt.id = 'world-menu-btn';
        worldOpt.className = 'menu-btn menu-world-btn';
        worldOpt.innerHTML = `<div class="menu-icon">🌎</div><div class="menu-label">WORLD</div>`;
        worldOpt.onclick = () => {
            worldPanelEl.style.display = 'block';
            worldPanelEl.scrollIntoView({ behavior: 'smooth', block: 'start' });
            worldPanelEl.focus();
            socket.emit("requestPublicWorlds");
            
            // Handle Visited Private Worlds
            const visited = JSON.parse(localStorage.getItem('ws_visited_private') || "[]");
            if (visited.length > 0) {
                socket.emit("requestVisitedWorldsMetadata", visited);
                document.getElementById('visited-private-worlds-section').style.display = 'block';
            } else {
                document.getElementById('visited-private-worlds-section').style.display = 'none';
            }

            document.getElementById('active-seed-val').textContent = window.currentSeedDisplay;
        };
        gameMenuPanel.appendChild(worldOpt);

        // Inventory Option
        const invOpt = document.createElement('div');
        invOpt.id = 'inventory-menu-btn';
        invOpt.className = 'menu-btn menu-inventory-btn';
        invOpt.innerHTML = `<div class="menu-icon">📦</div><div class="menu-label">INVENTORY</div>`;
        invOpt.onclick = () => {
            const pan = document.getElementById('inventory-panel');
            const isOpening = pan.style.display !== 'block';
            pan.style.display = isOpening ? 'block' : 'none';
            if (isOpening) {
                pan.scrollIntoView({ behavior: 'smooth', block: 'start' });
                pan.focus();
            }
            document.getElementById('craft-panel').style.display = 'none';
            updateAllResourceDisplays();
        };
        gameMenuPanel.appendChild(invOpt);

        // Craft Option
        const craftOpt = document.createElement('div');
        craftOpt.id = 'craft-menu-btn';
        craftOpt.className = 'menu-btn menu-craft-btn';
        craftOpt.innerHTML = `<div class="menu-icon">🛠️</div><div class="menu-label">CRAFT</div>`;
        craftOpt.onclick = () => {
            const pan = document.getElementById('craft-panel');
            const isOpening = pan.style.display !== 'block';
            pan.style.display = isOpening ? 'block' : 'none';
            if (isOpening) {
                pan.scrollIntoView({ behavior: 'smooth', block: 'start' });
                pan.focus();
            }
            document.getElementById('inventory-panel').style.display = 'none';
        };
        gameMenuPanel.appendChild(craftOpt);
    }

    // --- UNIVERSE LINK PANEL (DOM OVERLAY) ---
    const linkPanelHTML = `
        <div id="universe-link-panel" style="position:fixed; top:50%; left:50%; transform:translate(-50%,-50%); width:350px; padding:30px; background:rgba(0,0,0,0.95); border:2px solid #ffcc00; border-radius:15px; text-align:center; z-index:21000000; display:none; box-shadow:0 0 50px rgba(255,200,0,0.4); backdrop-filter:blur(10px); font-family:monospace;">
            <div id="universe-welcome-msg" style="color:#ffcc00; font-size:24px; font-weight:900; margin-bottom:20px; text-transform:uppercase; letter-spacing:2px;">Welcome to Unnamed Universe</div>
            <div style="color:#00ff00; font-size:12px; margin-bottom:25px; font-weight:bold; letter-spacing:1px;">DIMENSIONAL BRIDGE STABLE</div>
            <button id="enter-universe-final-btn" style="padding:15px 30px; background:linear-gradient(#ffcc00, #aa8800); border:2px solid #fff; border-radius:8px; color:black; font-weight:900; font-size:18px; cursor:pointer; box-shadow:0 0 20px rgba(255,200,0,0.6); transition:0.1s;">ENTER WORLD</button>
        </div>
    `;
    document.body.insertAdjacentHTML('beforeend', linkPanelHTML);

    const craftHTML = `
        <div id="craft-panel" tabindex="-1" style="position:absolute; top:50%; left:50%; transform:translate(-50%,-50%); width:360px; background:rgba(10,10,10,0.98); border:2px solid #00ff00; border-radius:12px; padding:20px; z-index:1000000; display:none; font-family:monospace; box-shadow: 0 0 40px rgba(0,0,0,0.9); backdrop-filter:blur(10px); cursor: move;">
            <div id="craft-close-x" style="position:absolute; top:8px; right:12px; cursor:pointer; color:#ff4444; font-weight:bold; font-size:18px;">×</div>
            <h4 style="margin:0 0 20px 0; color:#00ff00; text-align:center; letter-spacing:2px; text-transform:uppercase; border-bottom:1px solid #333; padding-bottom:10px;">CRAFTING BAY</h4>
            <div id="craft-list" style="display:flex; flex-direction:column; gap:12px;">
                <!-- PLANK RECIPE -->
                <div class="craft-item" style="background:rgba(255,255,255,0.05); padding:12px; border-radius:8px; border:1px solid #333; display:flex; justify-content:space-between; align-items:center;">
                    <div style="display:flex; flex-direction:column;">
                        <span style="color:#aaa; font-size:12px; font-weight:bold;">WOODEN PLANK x4</span>
                        <div style="display:flex; align-items:center; gap:5px; margin-top:5px;">
                            <span style="color:#666; font-size:9px;">REQS:</span>
                            <div style="display:flex; align-items:center; background:#000; padding:2px 6px; border-radius:4px; border:1px solid #444;">
                                <span style="font-size:12px; margin-right:4px;">🪵</span>
                                <span style="color:#0f0; font-size:10px; font-weight:bold;">1</span>
                            </div>
                        </div>
                    </div>
                    <button id="craft-plank-btn" style="background:#00ff00; color:#000; border:none; padding:10px 15px; border-radius:4px; cursor:pointer; font-weight:bold; font-size:11px;">CRAFT</button>
                </div>
                <!-- STICK RECIPE -->
                <div class="craft-item" style="background:rgba(255,255,255,0.05); padding:12px; border-radius:8px; border:1px solid #333; display:flex; justify-content:space-between; align-items:center;">
                    <div style="display:flex; flex-direction:column;">
                        <span style="color:#aaa; font-size:12px; font-weight:bold;">WOODEN STICK x6</span>
                        <div style="display:flex; align-items:center; gap:5px; margin-top:5px;">
                            <span style="color:#666; font-size:9px;">REQS:</span>
                            <div style="display:flex; align-items:center; background:#000; padding:2px 6px; border-radius:4px; border:1px solid #444;">
                                <span style="font-size:12px; margin-right:4px;">📏</span>
                                <span style="color:#0f0; font-size:10px; font-weight:bold;">2</span>
                            </div>
                        </div>
                    </div>
                    <button id="craft-stick-btn" style="background:#00ff00; color:#000; border:none; padding:10px 15px; border-radius:4px; cursor:pointer; font-weight:bold; font-size:11px;">CRAFT</button>
                </div>
                <!-- TORCH RECIPE -->
                <div class="craft-item" style="background:rgba(255,255,255,0.05); padding:12px; border-radius:8px; border:1px solid #333; display:flex; justify-content:space-between; align-items:center;">
                    <div style="display:flex; flex-direction:column;">
                        <span style="color:#aaa; font-size:12px; font-weight:bold;">TORCH x1</span>
                        <div style="display:flex; align-items:center; gap:5px; margin-top:5px;">
                            <span style="color:#666; font-size:9px;">REQS:</span>
                            <div style="display:flex; align-items:center; background:#000; padding:2px 6px; border-radius:4px; border:1px solid #444;">
                                <span style="font-size:12px; margin-right:4px;">🥢</span>
                                <span style="color:#0f0; font-size:10px; font-weight:bold;">1</span>
                            </div>
                        </div>
                    </div>
                    <button id="craft-torch-btn" style="background:#00ff00; color:#000; border:none; padding:10px 15px; border-radius:4px; cursor:pointer; font-weight:bold; font-size:11px;">CRAFT</button>
                </div>
                <!-- CAMPFIRE RECIPE -->
                <div class="craft-item" style="background:rgba(255,255,255,0.05); padding:12px; border-radius:8px; border:1px solid #333; display:flex; justify-content:space-between; align-items:center;">
                    <div style="display:flex; flex-direction:column;">
                        <span style="color:#aaa; font-size:12px; font-weight:bold;">CAMPFIRE x1</span>
                        <div style="display:flex; align-items:center; gap:5px; margin-top:5px;">
                            <span style="color:#666; font-size:9px;">REQS:</span>
                            <div style="display:flex; align-items:center; background:#000; padding:2px 6px; border-radius:4px; border:1px solid #444;">
                                <span style="font-size:12px; margin-right:4px;">🪵</span>
                                <span style="color:#0f0; font-size:10px; font-weight:bold;">2</span>
                            </div>
                            <div style="display:flex; align-items:center; background:#000; padding:2px 6px; border-radius:4px; border:1px solid #444;">
                                <span style="font-size:12px; margin-right:4px;">🥢</span>
                                <span style="color:#0f0; font-size:10px; font-weight:bold;">2</span>
                            </div>
                        </div>
                    </div>
                    <button id="craft-campfire-btn" style="background:#00ff00; color:#000; border:none; padding:10px 15px; border-radius:4px; cursor:pointer; font-weight:bold; font-size:11px;">CRAFT</button>
                </div>
            </div>
        </div>
    `;
    canvas_panel.insertAdjacentHTML('beforeend', craftHTML);

    const craftPanelEl = document.getElementById("craft-panel");
    if (craftPanelEl) makeDraggable(craftPanelEl);
    const invPanelEl = document.getElementById("inventory-panel");
    if (invPanelEl) makeDraggable(invPanelEl);

    document.getElementById('craft-plank-btn').onclick = () => {
        if ((window.inventory.wood || 0) >= 1) {
            window.inventory.wood--;
            window.inventory.plank = (window.inventory.plank || 0) + 4;
            playOrbSound();
            updateAllResourceDisplays();
            saveGameData();
            alert("Crafted 4 Wooden Planks!");
        } else {
            alert("Logistical Error: Insufficient Wood for crafting.");
        }
    };
    document.getElementById('craft-stick-btn').onclick = () => {
        if ((window.inventory.plank || 0) >= 2) {
            window.inventory.plank -= 2;
            window.inventory.stick = (window.inventory.stick || 0) + 6;
            playOrbSound();
            updateAllResourceDisplays();
            saveGameData();
            showNotification("Crafted 6 Wooden Sticks!", 'success', '🥢');
        } else {
            alert("Logistical Error: Insufficient Planks for crafting.");
        }
    };
    document.getElementById('craft-torch-btn').onclick = () => {
        if ((window.inventory.stick || 0) >= 1) {
            window.inventory.stick--;
            window.inventory.torch = (window.inventory.torch || 0) + 1;
            playOrbSound();
            updateAllResourceDisplays();
            saveGameData();
            showNotification("Crafted a Torch!", 'success', '🔦');
        } else {
            showNotification("Missing materials: 1 Stick required.", 'error', '🥢');
        }
    };

    document.getElementById('craft-campfire-btn').onclick = () => {
        if ((window.inventory.wood || 0) >= 2 && (window.inventory.stick || 0) >= 2) {
            window.inventory.wood -= 2;
            window.inventory.stick -= 2;
            window.inventory.campfire = (window.inventory.campfire || 0) + 1;
            playOrbSound();
            updateAllResourceDisplays();
            saveGameData();
            showNotification("Crafted a Campfire!", 'success', '🔥');
        } else {
            showNotification("Missing materials: 2 Wood and 2 Sticks required.", 'error', '🪵');
        }
    };

    document.getElementById('craft-close-x').onclick = () => document.getElementById('craft-panel').style.display = 'none';

    document.getElementById('enter-universe-final-btn').onclick = () => {
        playEchoPopSound();
        window.isWorldLoading = false;
        document.getElementById('universe-link-panel').style.display = 'none';
        try { 
            generate(); 
        } catch(e) { console.error(e); }
    };

    const buildMenuBtn = document.getElementById('build-menu-btn');
    if (buildMenuBtn) buildMenuBtn.onclick = () => {
        const p = document.getElementById('build-panel');
        p.style.display = 'block';
        p.scrollIntoView({ behavior: 'smooth', block: 'start' });
        p.focus();
        updateAllResourceDisplays();
        document.querySelectorAll('.build-slot').forEach(slot => {
            const type = slot.getAttribute('data-type');
            const priceTag = slot.querySelector('.price-tag');
            if (type === 'portal' || type === 'void' || type === 'whitehole') {
                if (window.purchased_special_blocks[type]) {
                    slot.style.opacity = '1';
                    if (priceTag) priceTag.style.display = 'none';
                } else {
                    slot.style.opacity = '0.5';
                }
            }
        });
        updateInventoryUI();
    };

    document.getElementById('build-close-x').onclick = () => {
        buildPanelEl.style.display = 'none';
        window.selectedBuildBlock = null;
        document.querySelectorAll('.build-slot').forEach(s => s.style.borderColor = '#555');
        const removalPanel = document.getElementById('item-removal-panel');
        if (removalPanel) removalPanel.remove();
    };

    document.getElementById('clear-build-selection').onclick = () => {
        window.selectedBuildBlock = null;
        document.querySelectorAll('.build-slot').forEach(s => s.style.borderColor = '#555');
    };

    if (buildMenuBtn) {
        const originalBuildClick = buildMenuBtn.onclick;
        buildMenuBtn.onclick = () => {
            originalBuildClick();
            configsPanelEl.style.display = 'none';
        };
    }

    document.querySelectorAll('.build-slot').forEach(slot => {
        slot.onclick = () => {
            const type = slot.getAttribute('data-type');
            
            if (type === 'hammer') {
                if ((window.orbs_balance || 0) < 500) { // Changed alert to showNotification
                    alert("Insufficient Orbs! Hammer requires 500 Orbs.");
                    return;
                }
            }
            
            // Check cost for glass/window blocks
            if (type === 'window') {
                if ((window.inventory.window || 0) <= 0) {
                    alert("Insufficient Glass! You have no glass windows in inventory.");
                    return;
                }
            }
            
            // Check for special block purchase
            if (type === 'portal' || type === 'void' || type === 'whitehole') {
                if (!window.purchased_special_blocks[type]) { // Changed alert to showNotification
                    const price = type === 'portal' ? 1000 : type === 'void' ? 1500 : 500;
                    if ((window.orbs_balance || 0) >= price) {
                        if (confirm(`Unlock ${type.toUpperCase()} block for ${price} Orbs?`)) {
                            window.orbs_balance -= price;
                            window.purchased_special_blocks[type] = true;
                            document.getElementById('shop-orbs-display').textContent = window.orbs_balance;
                            saveGameData();
                            slot.style.opacity = '1';
                            const priceTag = slot.querySelector('.price-tag');
                            if (priceTag) priceTag.style.display = 'none';
                        }
                        else return; // Changed alert to showNotification
                    } else {
                        alert(`Insufficient Orbs! Need ${price} to unlock.`);
                        return;
                    }
                }
            }

            document.querySelectorAll('.build-slot').forEach(s => s.style.borderColor = '#555');
            slot.style.borderColor = '#00ff00';
            window.selectedBuildBlock = type; // Changed alert to showNotification
        };
    });

    // Mouse tracking for Grid Highlight
    c.addEventListener('mousemove', (e) => {
        const rect = c.getBoundingClientRect();
        const scaleX = c.width / rect.width;
        const scaleY = c.height / rect.height;
        const mouseX = (e.clientX - rect.left) * scaleX + cameraX;
        const mouseY = (e.clientY - rect.top) * scaleY + cameraY;
        window.mouseGridX = Math.floor(mouseX / block_size);
        window.mouseGridY = Math.floor(mouseY / block_size);

        // --- 360 Degree Aim Tracking ---
        window.aimX = mouseX;
        window.aimY = mouseY;
        
        // Initial angle calculation (updated every frame in animate loop)
        const originY = y_pos - 1.5 * radius;
        window.aimAngle = Math.atan2(mouseY - originY, mouseX - x_pos);

        // Update player facing direction based on cursor
        if (mouseX < x_pos) window.playerFacingDir = -1;
        else window.playerFacingDir = 1;
    });

    // Accessibility check: returns true if block at gx, gy is adjacent to air or a non-solid block
    function isBlockExposed(gx, gy) {
        const neighbors = [
            {gx: gx + 1, gy: gy}, {gx: gx - 1, gy: gy},
            {gx: gx, gy: gy + 1}, {gx: gx, gy: gy - 1}
        ];
        const nearby = getBlocksNear(gx * block_size, gy * block_size, 1.5);
        for (let n of neighbors) {
            const block = nearby.find(b => b.gx === n.gx && b.gy === n.gy && !deadBlocks.has(b.id));
            if (!block || !block.is_solid) return true;
        }
        return false;
    }

    // Mouse handling for Build Mode (Moved out of draw loop for performance)
    c.addEventListener('click', (e) => {
        const rect = c.getBoundingClientRect();
        const scaleX = c.width / rect.width;
        const scaleY = c.height / rect.height;
        const mouseX = (e.clientX - rect.left) * scaleX + cameraX;
        const mouseY = (e.clientY - rect.top) * scaleY + cameraY;
        
        const gx = Math.floor(mouseX / block_size);
        const gy = Math.floor(mouseY / block_size);

        // --- 1. World Loading Screen Logic ---
        if (window.isWorldLoading) {
            const cMouseX = (e.clientX - rect.left) * scaleX;
            const cMouseY = (e.clientY - rect.top) * scaleY;
            const elapsed = Date.now() - (window.worldLoadingStart || Date.now());
            if (elapsed >= 2000) {
                const btnW = 240, btnH = 60;
                const btnX = (c.width - btnW) / 2;
                const btnY = (c.height * 0.75) - btnH / 2;
                if (cMouseX >= btnX && cMouseX <= btnX + btnW && cMouseY >= btnY && cMouseY <= btnY + btnH) {
                    window.worldLoadingStart = Date.now() + 5000;
                    setTimeout(() => { window.isWorldLoading = false; generate(); }, 1000);
                }
            }
            return;
        }

        // Optimize INP: Perform single lookup for block at coordinates instead of multiple .find calls
        const targetBlock = blocks_storage.find(b => b.gx === gx && b.gy === gy);

        // Block removal/interaction guard: only allow if block is exposed to air/player
        if (targetBlock && !isBlockExposed(gx, gy)) return;

        // --- 2. Chest Interaction ---
        if (targetBlock && targetBlock.type === 'chest' && !window.selectedBuildBlock) {
            window.currentChestBlock = targetBlock;
            document.getElementById('chest-panel').style.display = 'block';
            updateChestUI(targetBlock);
            return;
        }

        // --- 3. Door Interaction ---
        const doorBlock = (targetBlock && targetBlock.type === 'door') ? targetBlock : blocks_storage.find(b => b.type === 'door' && b.gx === gx && b.isTallDoor && b.gy === gy - 1);
        if (doorBlock && !window.selectedBuildBlock) {
            doorBlock.state = doorBlock.state === 'open' ? 'closed' : 'open';
            doorBlock.swingAngle = 0; // Reset animation
            doorBlock.is_solid = doorBlock.state === 'closed'; 
            playDoorSound();
            
            const pairedDoor = blocks_storage.find(b => b.gx === gx && b.type === 'door' && b.id !== doorBlock.id && (b.gy === gy - 1 || b.gy === gy + 1));
            if (pairedDoor) {
                pairedDoor.state = doorBlock.state;
                pairedDoor.swingAngle = 0;
                pairedDoor.is_solid = doorBlock.is_solid;
                if (socket && socket.connected) socket.emit("blockUpdate", { id: pairedDoor.id, state: pairedDoor.state, is_solid: pairedDoor.is_solid });
            }
            if (socket && socket.connected) socket.emit("blockUpdate", { id: doorBlock.id, state: doorBlock.state, is_solid: doorBlock.is_solid });
            return;
        }

        // --- 4. Item Removal (only when no build mode active) ---
        if (!window.selectedBuildBlock) {
            if (targetBlock) {
                // Ignore removal for core universe structures
                if (["void", "whitehole", "spawn_foundation", "spawn_portal"].includes(targetBlock.type)) return;
                
                showItemRemovalPanel(targetBlock, e.clientX, e.clientY);
                return;
            }
        }

        // --- 5. Hammer Mode ---
        if (window.selectedBuildBlock === "hammer") {
            if ((window.orbs_balance || 0) < 500) {
                showNotification("Insufficient Orbs for Hammer! Need 500 Orbs.", 'warning', '🔨');
                return;
            }
                if (targetBlock && ["solid", "bomb", "brick", "brick_wall", "brick_backwall"].includes(targetBlock.type)) {
                window.orbs_balance -= 500;
                document.getElementById('shop-orbs-display').textContent = window.orbs_balance;
                showItemRemovalPanel(targetBlock, e.clientX, e.clientY);
                saveGameData();
            }
            return;
        }

        // --- 5B. Prevent clicking on brick/brick_backwall without hammer ---
        if (targetBlock && (targetBlock.type === "brick" || targetBlock.type === "brick_backwall" || targetBlock.type === "brick_wall")) {
            // Brick blocks can only be broken with hammer, not by regular clicking
            return;
        }

        // --- 5C. Painting Logic ---
        if (window.selectedBuildBlock === "paint") {
            if (targetBlock && (targetBlock.has_backwall || targetBlock.type === "brick_backwall" || targetBlock.type === "brick" || targetBlock.type === "brick_wall")) {
                if ((window.orbs_balance || 0) < 10) { // Changed alert to showNotification
                    alert("Insufficient Orbs for painting protocol! Need 10 Orbs.");
                    return;
                }
                const paintColor = document.getElementById('paint-color-picker').value;
                window.orbs_balance -= 10;
                targetBlock.houseBrickColor = paintColor;
                if (targetBlock.type === "brick" || targetBlock.type === "brick_wall") targetBlock.color = paintColor;
                
                document.getElementById('shop-orbs-display').textContent = window.orbs_balance;
                playOrbSound();
                saveGameData();
                if (socket && socket.connected) socket.emit("blockUpdate", { id: targetBlock.id, houseBrickColor: targetBlock.houseBrickColor, color: targetBlock.color });
                return;
            }
        }

        // --- 6. Build Mode ---
        if (!window.selectedBuildBlock) return;
        
        if (window.selectedBuildBlock === 'leaf') { // Changed alert to showNotification
            showNotification("Structural Constraint: Leaf blocks can only exist as natural tree canopies.", 'warning', '🍃');
            return;
        }
        
        if (window.selectedBuildBlock === 'stick') {
             showNotification("Utility Constraint: Sticks are crafting components and cannot be deployed as structures.", 'info', '🥢');
             return;
        }

        // CHECK PLACEMENT RESTRICTIONS: Cannot place on protected blocks or structures
        const protectedTypes = ["solid", "bomb", "void", "whitehole", "portal", "spawn_portal", "brick", "brick_wall", "door", "chest", "window", "torch", "campfire", "chair", "table", "wood", "rip", "trapdoor", "ladder"];
        
        const targetIsBackwall = targetBlock && (targetBlock.type === "brick_backwall" || targetBlock.type === "inherited_texture" || targetBlock.has_backwall);
        const backwallMetadata = targetIsBackwall ? (targetBlock.inheritedFrom || { blockType: targetBlock.type, blockColor: targetBlock.color || targetBlock.houseBrickColor }) : null;

        if (targetBlock && protectedTypes.includes(targetBlock.type)) { // Changed alert to showNotification
            return showNotification("Cannot place blocks on protected structures!", 'error', '🚫');
        }

        const key = `${gx},${gy}`;
        // CHECK INVENTORY
        const furnitureCosts = { chair: 5, table: 8 };
        if (furnitureCosts[window.selectedBuildBlock]) { // Changed alert to showNotification
            if ((window.inventory.wood || 0) < furnitureCosts[window.selectedBuildBlock]) return alert("Insufficient Wood!");
            window.inventory.wood -= furnitureCosts[window.selectedBuildBlock];
        } else if (window.inventory.hasOwnProperty(window.selectedBuildBlock)) {
            if ((window.inventory[window.selectedBuildBlock] || 0) <= 0) return alert("Out of resources!");
            window.inventory[window.selectedBuildBlock]--;
        }

        if (Math.abs(gx - 17) <= 2 && Math.abs(gy - 17) <= 2) return alert("Spawn protected!");
 // Changed alert to showNotification
        // REMOVE TERRAIN IF PRESENT (but allow placement on empty spaces)
        if (targetBlock) {
            // Only remove terrain blocks, not structures
            if (!protectedTypes.includes(targetBlock.type) && targetBlock.type !== "leaf") {
                const existingIdx = blocks_storage.indexOf(targetBlock);
                blocks_storage.splice(existingIdx, 1);
                // Award resources for breaking terrain
                if (targetBlock.type === "cash") window.orbs_balance += 1;
                else if (window.inventory.hasOwnProperty(targetBlock.type)) window.inventory[targetBlock.type]++;
            }
        }

        const newBlock = {
            id: key, x: gx * block_size, y: gy * block_size, gx: gx, gy: gy,
            width: block_size, height: block_size, visible: true, opacity: 1, fading: false,
            has_backwall: targetIsBackwall,
            inheritedFrom: backwallMetadata,
            is_solid: ["solid", "brick", "plank", "chest", "stone", "wood", "cash"].includes(window.selectedBuildBlock),
            isDoorPart: window.selectedBuildBlock === "door",
            type: window.selectedBuildBlock,
            is_placed: true, // Locally placed blocks are persistent
            items: window.selectedBuildBlock === 'chest' ? new Array(10).fill(null) : undefined,
            color: window.selectedBuildBlock === "solid" ? "#ff1111" : 
                   window.selectedBuildBlock === "brick" ? "#8b3a3a" :
                   window.selectedBuildBlock === "plank" ? "#deb887" :
                   window.selectedBuildBlock === "stone" ? "#777777" :
                   window.selectedBuildBlock === "wood" ? "#8b4513" :
                   window.selectedBuildBlock === "torch" ? "#ffff00" :
                   window.selectedBuildBlock === "window" ? "#87ceeb" :
                   window.selectedBuildBlock === "door" ? "#5d2906" :
                   window.selectedBuildBlock === "trapdoor" ? "#6b4423" :
                   window.selectedBuildBlock === "chest" ? "#8b4513" :
                   window.selectedBuildBlock === "portal" ? "#800080" : (window.selectedBuildBlock === "ladder" ? "#8b4513" : "#ffffff"),
            state: ["door", "trapdoor"].includes(window.selectedBuildBlock) ? "closed" : undefined
        };

        addBlockToWorld(newBlock);
        activeChunks.add(key);
        deadBlocks.delete(key); // Remove from deadBlocks so newly placed blocks render

        // --- CEILING TEXTURE INHERITANCE SYSTEM ---
        // Triggered only during manual placement: extends textures down as backwalls
        const backwallExclusions = ["torch", "campfire", "void", "whitehole", "orb", "solid", "ladder"];
        if (!backwallExclusions.includes(newBlock.type)) {
            let fillY = gy + 1;
            // Scan down up to 64 blocks or until hitting another block
            while (fillY < gy + 64 && fillY < window.worldHeight) {
                const checkKey = `${gx},${fillY}`;
                const existing = blocks_storage.find(b => b.gx === gx && b.gy === fillY && !deadBlocks.has(b.id));
                
                if (existing) break; // Stop at the first block found

                const inheritedBackwall = {
                    id: checkKey,
                    x: gx * block_size,
                    y: fillY * block_size,
                    gx: gx,
                    gy: fillY,
                    width: block_size,
                    height: block_size,
                    visible: true,
                    opacity: 1,
                    fading: false,
                    is_solid: false,
                    type: "inherited_texture",
                    inheritedFrom: {
                        blockType: newBlock.type,
                        blockColor: newBlock.color || "#8b3a3a"
                    },
                    has_backwall: true
                };

                addBlockToWorld(inheritedBackwall);
                activeChunks.add(checkKey);
                deadBlocks.delete(checkKey);
                
                if (socket && socket.connected) socket.emit("placeBlock", inheritedBackwall);
                fillY++;
            }
        }
        
        // DOORS: Automatically place second door block above (make 2 blocks tall)
        if (window.selectedBuildBlock === "door") {
            const doorAboveKey = `${gx},${gy - 1}`;
            // Check if space above is free
            const spaceAboveExists = blocks_storage.some(b => b.gx === gx && b.gy === gy - 1 && !deadBlocks.has(b.id) && b.type !== "cash" && b.type !== "stone");
            if (!spaceAboveExists) {
                const doorAbove = {
                    id: doorAboveKey,
                    x: gx * block_size,
                    y: (gy - 1) * block_size,
                    gx: gx,
                    gy: gy - 1,
                    width: block_size,
                    height: block_size,
                    visible: true,
                    opacity: 1,
                    fading: false,
                    is_solid: false,
                    isDoorPart: true,
                    type: "door",
                    color: "#5d2906",
                    state: "closed"
                };
                addBlockToWorld(doorAbove);
                activeChunks.add(doorAboveKey);
                deadBlocks.delete(doorAboveKey);
            }
        }
        
        // --- PLACEMENT VALIDATION FOR TORCHES AND CAMPFIRES ---
        if (window.selectedBuildBlock === 'campfire') {
            // Campfires require a solid block directly below for support OR a backwall
            const hasBackwall = newBlock.has_backwall;
            const supportBlockBelow = blocks_storage.find(b => 
                b.gx === gx && b.gy === (gy + 1) && 
                !deadBlocks.has(b.id) && 
                b.is_solid === true &&
                !['torch', 'campfire', 'door', 'trapdoor', 'window'].includes(b.type)
            );
            
            if (!supportBlockBelow && !hasBackwall) {
                showNotification('Campfires require support (floor or backwall)!', 'warning', '⚠️');
                removeBlockFromWorld(key);
                window.inventory.campfire = (window.inventory.campfire || 0) + 1; // Refund
                updateAllResourceDisplays();
                return;
            }
        }
        
        if (window.selectedBuildBlock === 'torch') {
            // Torches require support: either a solid block below, or a block to the left/right OR a backwall
            const hasBackwall = newBlock.has_backwall;
            const supportBlockBelow = blocks_storage.find(b => 
                b.gx === gx && b.gy === (gy + 1) && 
                !deadBlocks.has(b.id) && 
                b.is_solid === true &&
                !['torch', 'campfire', 'door', 'trapdoor', 'window'].includes(b.type)
            );
            
            const supportBlockLeft = blocks_storage.find(b => 
                b.gx === (gx - 1) && b.gy === gy && 
                !deadBlocks.has(b.id) && 
                b.is_solid === true &&
                !['torch', 'campfire', 'door', 'trapdoor', 'window'].includes(b.type)
            );
            
            const supportBlockRight = blocks_storage.find(b => 
                b.gx === (gx + 1) && b.gy === gy && 
                !deadBlocks.has(b.id) && 
                b.is_solid === true &&
                !['torch', 'campfire', 'door', 'trapdoor', 'window'].includes(b.type)
            );
            
            if (!supportBlockBelow && !supportBlockLeft && !supportBlockRight && !hasBackwall) {
                showNotification('Torches need support (wall, floor or backwall)!', 'warning', '⚠️');
                removeBlockFromWorld(key);
                window.inventory.torch = (window.inventory.torch || 0) + 1; // Refund
                updateAllResourceDisplays();
                return;
            }
        }

        if (window.selectedBuildBlock === 'ladder') {
            // Ladders require support: floor, backwall, or another ladder (stacking)
            const hasBackwall = newBlock.has_backwall;
            const supportBlockBelow = blocks_storage.find(b => 
                b.gx === gx && b.gy === (gy + 1) && 
                !deadBlocks.has(b.id) && 
                (b.is_solid === true || b.type === 'ladder')
            );
            const supportBlockAbove = blocks_storage.find(b => 
                b.gx === gx && b.gy === (gy - 1) && 
                !deadBlocks.has(b.id) && 
                b.type === 'ladder'
            );
            
            if (!supportBlockBelow && !supportBlockAbove && !hasBackwall) {
                showNotification('Ladders require support (floor, ladder, or backwall)!', 'warning', '🪜');
                removeBlockFromWorld(key);
                window.inventory.ladder = (window.inventory.ladder || 0) + 1; // Refund
                updateAllResourceDisplays();
                return;
            }
        }
        
        if (window.selectedBuildBlock === 'chest') {
            // Chests require support: floor or backwall
            const hasBackwall = newBlock.has_backwall;
            const supportBlockBelow = blocks_storage.find(b => 
                b.gx === gx && b.gy === (gy + 1) && 
                !deadBlocks.has(b.id) && 
                b.is_solid === true &&
                !['torch', 'campfire', 'door', 'trapdoor', 'window'].includes(b.type)
            );
            
            if (!supportBlockBelow && !hasBackwall) {
                showNotification('Chests require support (floor or backwall)!', 'warning', '⚠️');
                removeBlockFromWorld(key);
                window.inventory.chest = (window.inventory.chest || 0) + 1; // Refund
                updateAllResourceDisplays();
                return;
            }
        }
        
        if (socket && socket.connected) socket.emit("placeBlock", newBlock);
        updateAllResourceDisplays();
    });

    function addBlockToWorld(block) {
        const cx = Math.floor(block.gx / CHUNK_SIZE);
        const cy = Math.floor(block.gy / CHUNK_SIZE);
        const chunkKey = `${cx},${cy}`;
        let chunk = window.worldChunks.get(chunkKey);
        if (!chunk) {
            chunk = [];
            window.worldChunks.set(chunkKey, chunk);
        }
        // --- CRITICAL FIX: Prevent stale/duplicate entries in both Map and Array ---
        const existingIdx = chunk.findIndex(b => b.gx === block.gx && b.gy === block.gy);
        if (existingIdx !== -1) {
            chunk.splice(existingIdx, 1);
            // Keep blocks_storage in sync to avoid O(N) lookup later
            blocks_storage = blocks_storage.filter(b => b.gx !== block.gx || b.gy !== block.gy);
        }
        chunk.push(block);
        blocks_storage.push(block);
    }

    function removeBlockFromWorld(blockId) {
        const parts = blockId.split(',');
        if (parts.length !== 2) return;
        const gx = parseInt(parts[0]), gy = parseInt(parts[1]);
        const chunkKey = `${Math.floor(gx / CHUNK_SIZE)},${Math.floor(gy / CHUNK_SIZE)}`;
        
        // 1. Authoritative Map Cleanup (Prevents block resurrection)
        const chunk = window.worldChunks.get(chunkKey);
        if (chunk) {
            const idx = chunk.findIndex(b => b.id === blockId);
            if (idx !== -1) chunk.splice(idx, 1);
        }

        // 2. State & Array Cleanup
        blocks_storage = blocks_storage.filter(b => b.id !== blockId);
        activeChunks.delete(blockId);
        deadBlocks.add(blockId);
    }

    function getBlocksNear(x, y, rangeInBlocks) {
        const cx = Math.floor(x / (block_size * CHUNK_SIZE)), cy = Math.floor(y / (block_size * CHUNK_SIZE));
        const cRange = Math.ceil(rangeInBlocks / CHUNK_SIZE) + 1;
        let blocks = [];
        for (let ix = cx - cRange; ix <= cx + cRange; ix++) {
            for (let iy = cy - cRange; iy <= cy + cRange; iy++) {
                const chunk = window.worldChunks.get(`${ix},${iy}`);
                if (chunk) blocks.push(...chunk);
            }
        }
        return blocks;
    }

    const shootControlsPanel = document.getElementById('shoot-controls-panel');
    if (shootControlsPanel) {
        shootControlsPanel.innerHTML = `
            <button id="shoot-key" style="width:100%; height:60px; background:linear-gradient(#444, #222); border:2px solid #ff4444; color:#ff4444; border-radius:12px; cursor:pointer; font-size:20px; font-weight:bold; text-transform:uppercase; box-shadow: 0 4px 15px rgba(255,0,0,0.2); display:block; margin:0 auto;">FIRE WEAPON</button>
        `;
        shootControlsPanel.style.display = 'flex';
        shootControlsPanel.style.justifyContent = 'center';
        shootControlsPanel.style.alignItems = 'center';
    }

    const ctrlPanel = document.getElementById('canvas-control-panel');
    if (ctrlPanel) {
        ctrlPanel.style.gap = "10px";
        ctrlPanel.style.padding = "15px";
        ctrlPanel.style.height = "auto";
        ctrlPanel.style.minHeight = "unset";
        ctrlPanel.style.alignContent = "center";
        ctrlPanel.insertAdjacentHTML('afterbegin', `
            <div id="joystick-panel" style="width:100px; height:100px; background:rgba(20,20,20,0.95); border:2px solid #00aaff; border-radius:50%; display:none; z-index:1000000; box-shadow: 0 0 30px rgba(0,170,255,0.5); cursor: grab; position: relative; margin: 5px auto; grid-column: span 3;" data-dragging="false" data-touch-id="null">
                <div id="joystick-handle" style="position:absolute; top:50%; left:50%; transform:translate(-50%,-50%); width:40px; height:40px; background:radial-gradient(circle, #00ff00, #00aa00); border-radius:50%; border:2px solid #00ff00; box-shadow: 0 0 15px rgba(0,255,0,0.8); cursor: grab;"></div>
            </div>
        `);
    }

    // --- IMPROVED MOVEMENT CONTROLS STYLING ---
    const movementKeys = ['move-up-key', 'move-down-key', 'move-left-key', 'move-right-key'];
    movementKeys.forEach(id => {
        const btn = document.getElementById(id);
        if (btn) {
            btn.setAttribute('data-arrow-control', 'true');
            btn.style.cssText = `
                width: 60px; height: 60px; 
                background: linear-gradient(145deg, #222, #000);
                color: #00ffff; border: 2px solid #00ffff;
                border-radius: 12px; cursor: pointer;
                font-size: 22px; font-weight: bold;
                display: flex; align-items: center; justify-content: center;
                box-shadow: 0 4px 15px rgba(0,255,255,0.1);
                transition: all 0.1s ease;
                text-shadow: 0 0 5px #00ffff;
            `;
            const originalDown = btn.onmousedown;
            btn.onmousedown = (e) => {
                btn.style.transform = "scale(0.92)";
                btn.style.background = "#004444";
                if (originalDown) originalDown.call(btn, e);
            };
            btn.onmouseup = () => {
                btn.style.transform = "scale(1)";
                btn.style.background = "linear-gradient(145deg, #222, #000)";
            };
            btn.onmouseleave = btn.onmouseup;
        }
    });

    // --- 5. ASSETS & SOUND ENGINE ---
    const diamond_sprite = new Image(); diamond_sprite.src = "Images/Diamond-icon.png";
    const tycoon_sprite = new Image(); tycoon_sprite.src = "Images/Tycoon-score-balance-icon.png";
    const audioCtx = new (window.AudioContext || window.webkitAudioContext)();

    function playPopSound() {
        if (audioCtx.state === 'suspended') audioCtx.resume();
        const osc = audioCtx.createOscillator();
        const g = audioCtx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(600, audioCtx.currentTime);
        osc.frequency.exponentialRampToValueAtTime(100, audioCtx.currentTime + 0.1);
        g.gain.setValueAtTime(0.1, audioCtx.currentTime);
        g.gain.exponentialRampToValueAtTime(0.01, audioCtx.currentTime + 0.1);
        osc.connect(g); g.connect(audioCtx.destination);
        osc.start(); osc.stop(audioCtx.currentTime + 0.1);
    }

    function playBombSound() {
        if (audioCtx.state === 'suspended') audioCtx.resume();
        const osc = audioCtx.createOscillator();
        const g = audioCtx.createGain();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(120, audioCtx.currentTime);
        osc.frequency.exponentialRampToValueAtTime(0.01, audioCtx.currentTime + 0.6);
        g.gain.setValueAtTime(0.8, audioCtx.currentTime); 
        g.gain.linearRampToValueAtTime(0, audioCtx.currentTime + 0.6);
        osc.connect(g); g.connect(audioCtx.destination);
        osc.start(); osc.stop(audioCtx.currentTime + 0.6);
    }

    function playHealSound() {
        if (audioCtx.state === 'suspended') audioCtx.resume();
        const now = audioCtx.currentTime;
        [440, 880].forEach((freq, i) => {
            const osc = audioCtx.createOscillator();
            const g = audioCtx.createGain();
            osc.frequency.setValueAtTime(freq, now + (i * 0.05));
            osc.frequency.exponentialRampToValueAtTime(freq * 1.5, now + 0.2 + (i * 0.05));
            g.gain.setValueAtTime(0.1, now);
            g.gain.exponentialRampToValueAtTime(0.01, now + 0.3);
            osc.connect(g); g.connect(audioCtx.destination);
            osc.start(now + (i * 0.05)); osc.stop(now + 0.3);
        });
    }

    function lerpColor(a, b, amount) {
        const ah = parseInt(a.replace(/#/g, ''), 16),
            ar = ah >> 16, ag = (ah >> 8) & 0xff, ab = ah & 0xff,
            bh = parseInt(b.replace(/#/g, ''), 16),
            br = bh >> 16, bg = (bh >> 8) & 0xff, bb = bh & 0xff,
            rr = ar + amount * (br - ar),
            rg = ag + amount * (bg - ag),
            rb = ab + amount * (bb - ab);
        return '#' + ((1 << 24) + (Math.round(rr) << 16) + (Math.round(rg) << 8) + Math.round(rb)).toString(16).slice(1);
    }

    function playDiamondSound() {
        if (audioCtx.state === 'suspended') audioCtx.resume();
        const now = audioCtx.currentTime;
        const osc = audioCtx.createOscillator();
        const g = audioCtx.createGain();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(1200, now);
        osc.frequency.exponentialRampToValueAtTime(2400, now + 0.1);
        g.gain.setValueAtTime(0.1, now);
        g.gain.exponentialRampToValueAtTime(0.001, now + 0.2);
        osc.connect(g); g.connect(audioCtx.destination);
        osc.start(); osc.stop(now + 0.2);
    }

    function playTycoonSound() {
        if (audioCtx.state === 'suspended') audioCtx.resume();
        const now = audioCtx.currentTime;
        const osc = audioCtx.createOscillator();
        const g = audioCtx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(400, now);
        osc.frequency.setValueAtTime(600, now + 0.05);
        osc.frequency.setValueAtTime(800, now + 0.1);
        g.gain.setValueAtTime(0.1, now);
        g.gain.exponentialRampToValueAtTime(0.001, now + 0.2);
        osc.connect(g); g.connect(audioCtx.destination);
        osc.start(); osc.stop(now + 0.2);
    }

    function playSingularityBeep(intensity) {
        const now = Date.now();
        const interval = 150 + (1 - intensity) * 850; 
        if (now - (window.lastBeepTime || 0) < interval) return;
        window.lastBeepTime = now;

        if (audioCtx.state === 'suspended') audioCtx.resume();
        const osc = audioCtx.createOscillator();
        const g = audioCtx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(300 + intensity * 700, audioCtx.currentTime);
        g.gain.setValueAtTime(0.08 * intensity, audioCtx.currentTime);
        g.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + 0.15);
        osc.connect(g); g.connect(audioCtx.destination);
        osc.start(); osc.stop(audioCtx.currentTime + 0.15);
    }

    function playOrbSound() {
        if (audioCtx.state === 'suspended') audioCtx.resume();
        const now = audioCtx.currentTime;
        const osc = audioCtx.createOscillator();
        const g = audioCtx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(800, now);
        osc.frequency.exponentialRampToValueAtTime(1200, now + 0.1);
        g.gain.setValueAtTime(0.05, now);
        g.gain.exponentialRampToValueAtTime(0.001, now + 0.1);
        osc.connect(g); g.connect(audioCtx.destination);
        osc.start(now); osc.stop(now + 0.1);
    }

    function playPeashooterSound() {
        if (audioCtx.state === 'suspended') audioCtx.resume();
        const now = audioCtx.currentTime;
        const osc = audioCtx.createOscillator();
        const g = audioCtx.createGain();
        osc.type = 'square';
        osc.frequency.setValueAtTime(800, now);
        osc.frequency.exponentialRampToValueAtTime(400, now + 0.05);
        g.gain.setValueAtTime(0.05, now);
        g.gain.exponentialRampToValueAtTime(0.001, now + 0.1);
        osc.connect(g); g.connect(audioCtx.destination);
        osc.start(); osc.stop(now + 0.1);
    }

    function playLaserSound(start = true) {
        if (audioCtx.state === 'suspended') audioCtx.resume();
        const now = audioCtx.currentTime;
        
        if (start) {
            // If sound is already playing, don't restart it
            if (window.activeLaserOsc) return;
            
            // Create new oscillator for laser sound
            window.activeLaserOsc = audioCtx.createOscillator();
            window.activeLaserGain = audioCtx.createGain();
            window.activeLaserOsc.type = 'sawtooth';
            window.activeLaserOsc.frequency.setValueAtTime(800, now);
            window.activeLaserGain.gain.setValueAtTime(0, now);
            window.activeLaserGain.gain.linearRampToValueAtTime(0.08, now + 0.05);
            window.activeLaserOsc.connect(window.activeLaserGain);
            window.activeLaserGain.connect(audioCtx.destination);
            window.activeLaserOsc.start();
        } else if (window.activeLaserOsc) {
            // Stop the sound gracefully
            try {
                window.activeLaserGain.gain.linearRampToValueAtTime(0, now + 0.05);
                window.activeLaserOsc.stop(now + 0.1);
            } catch (e) {
                // Oscillator already stopped, ignore error
            }
            window.activeLaserOsc = null;
            window.activeLaserGain = null;
        }
    }

    function playVulcanSound() {
        if (audioCtx.state === 'suspended') audioCtx.resume();
        const now = audioCtx.currentTime;
        const osc = audioCtx.createOscillator();
        const g = audioCtx.createGain();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(200 + Math.random() * 100, now);
        g.gain.setValueAtTime(0.03, now);
        g.gain.exponentialRampToValueAtTime(0.001, now + 0.05);
        osc.connect(g); g.connect(audioCtx.destination);
        osc.start(); osc.stop(now + 0.05);
    }

    function playEchoPopSound() {
        if (audioCtx.state === 'suspended') audioCtx.resume();
        const now = audioCtx.currentTime;
        [0, 0.08, 0.16].forEach(delay => {
            const osc = audioCtx.createOscillator();
            const g = audioCtx.createGain();
            osc.type = 'sine';
            osc.frequency.setValueAtTime(500 - (delay * 1000), now + delay);
            osc.frequency.exponentialRampToValueAtTime(50, now + delay + 0.15);
            g.gain.setValueAtTime(0.12 / (delay * 10 + 1), now + delay);
            g.gain.exponentialRampToValueAtTime(0.001, now + delay + 0.15);
            osc.connect(g); g.connect(audioCtx.destination);
            osc.start(now + delay); osc.stop(now + delay + 0.15);
        });
    }

    function playTrapdoorSound() {
        if (audioCtx.state === 'suspended') audioCtx.resume();
        const now = audioCtx.currentTime;
        const osc = audioCtx.createOscillator();
        const g = audioCtx.createGain();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(180, now);
        osc.frequency.exponentialRampToValueAtTime(60, now + 0.12);
        g.gain.setValueAtTime(0.15, now);
        g.gain.exponentialRampToValueAtTime(0.01, now + 0.12);
        osc.connect(g); g.connect(audioCtx.destination);
        osc.start(); osc.stop(now + 0.12);
    }

    function playDoorSound() {
        if (audioCtx.state === 'suspended') audioCtx.resume();
        const now = audioCtx.currentTime;
        const osc = audioCtx.createOscillator();
        const g = audioCtx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(220, now);
        osc.frequency.exponentialRampToValueAtTime(110, now + 0.15);
        g.gain.setValueAtTime(0.12, now);
        g.gain.exponentialRampToValueAtTime(0.01, now + 0.15);
        osc.connect(g); g.connect(audioCtx.destination);
        osc.start(); osc.stop(now + 0.15);
    }

    // --- 6. NOISE ENGINE (NOW DYNAMIC) ---
    let noiseSeed = 1337; 
    function getNoise(x, y) {
        let n = Math.sin(x * 12.9898 + y * 78.233 + noiseSeed) * 43758.5453123;
        return n - Math.floor(n);
    }
    
    function getSmoothNoise(x, y) {
        let corners = (getNoise(x-1, y-1) + getNoise(x+1, y-1) + getNoise(x-1, y+1) + getNoise(x+1, y+1)) / 16;
        let sides   = (getNoise(x-1, y) + getNoise(x+1, y) + getNoise(x, y-1) + getNoise(x, y+1)) / 8;
        let center  =  getNoise(x, y) / 4;
        return corners + sides + center;
    }

    function getProceduralTerrainColor(gx, gy) {
        let val = getSmoothNoise(gx * 0.4, gy * 0.4); 
        if (val < 0.20) return "hsl(210, 45%, 25%)"; 
        if (val < 0.40) return "hsl(200, 40%, 35%)"; 
        if (val < 0.50) return "hsl(45, 35%, 45%)";  
        if (val < 0.75) return "hsl(125, 30%, 35%)"; 
        return "hsl(0, 0%, 40%)";                    
    }

    // --- PERFORMANCE OPTIMIZATION: Fast Proximity Checks ---
    // These replace expensive .some() array loops with optimized checks
    function isNearHouse(gx, gy, radius = 300) {
        for (const h of window.brickHousePositions) {
            if (Math.abs(gx - h.x) <= radius && Math.abs(gy - h.y) <= radius) return true;
        }
        return false;
    }
    
    function isNearTree(gx, gy, radius = 15) {
        for (const t of window.treePositions) {
            if (Math.abs(gx - t.x) < radius && Math.abs(gy - t.y) < radius) return true;
        }
        return false;
    }
    
    function isNearAnomaly(gx, gy, radius = 10) {
        for (const p of window.anomalyPositions) {
            if (Math.hypot(p.gx - gx, p.gy - gy) < radius) return true;
        }
        return false;
    }
    
    function isNearBomb(gx, gy, radius = 10) {
        // Use blocks_storage directly with fast rejection via distance check
        for (const b of blocks_storage) {
            if (b.type === "bomb" && Math.abs(b.gx - gx) < radius && Math.abs(b.gy - gy) < radius) return true;
        }
        return false;
    }

    // --- COLOR UTILITY FUNCTIONS FOR BRICK TEXTURE INHERITANCE ---
    function hexToDarker(hexColor, factor = 0.7) {
        // Convert hex or color name to darker shade
        if (!hexColor) return "#2a1010";
        try {
            const canvas = document.createElement('canvas');
            canvas.width = canvas.height = 1;
            const ctx = canvas.getContext('2d');
            ctx.fillStyle = hexColor;
            ctx.fillRect(0, 0, 1, 1);
            const imageData = ctx.getImageData(0, 0, 1, 1).data;
            const r = Math.floor(imageData[0] * factor);
            const g = Math.floor(imageData[1] * factor);
            const b = Math.floor(imageData[2] * factor);
            return `rgb(${r},${g},${b})`;
        } catch (e) {
            return "#2a1010";
        }
    }

    function adjustBrightness(color, amount = 0) {
        // Add variance to color brightness for texture depth
        if (!color) return "#4a3030";
        try {
            const canvas = document.createElement('canvas');
            canvas.width = canvas.height = 1;
            const ctx = canvas.getContext('2d');
            ctx.fillStyle = color;
            ctx.fillRect(0, 0, 1, 1);
            const imageData = ctx.getImageData(0, 0, 1, 1).data;
            const r = Math.max(0, Math.min(255, imageData[0] + imageData[0] * amount));
            const g = Math.max(0, Math.min(255, imageData[1] + imageData[1] * amount));
            const b = Math.max(0, Math.min(255, imageData[2] + imageData[2] * amount));
            return `rgb(${Math.round(r)},${Math.round(g)},${Math.round(b)})`;
        } catch (e) {
            return color;
        }
    }

    // --- 7. ADMIN SYNC LOGIC ---
    const syncInputs = (type, val) => {
        const slider = document.getElementById(`input-${type}`);
        const num = document.getElementById(`num-${type}`);
        if(slider) slider.value = val;
        if(num) num.value = val;
    };

    ['v', 'solid', 'diamond', 'tycoon', 'bomb', 'orb', 'orb-reward', 'size', 'peashooter-rate', 'laser-power', 'brick-chance'].forEach(id => {
        const slider = document.getElementById(`input-${id}`);
        const num = document.getElementById(`num-${id}`);
        if (slider && num) {
            slider.oninput = () => num.value = slider.value;
            num.oninput = () => slider.value = num.value;
        }
    });
    document.getElementById('input-vulcan-rate').oninput = (e) => document.getElementById('num-vulcan-rate').value = e.target.value;

    document.getElementById('admin-close-x').onclick = () => {
        adminPanelEl.style.width = "180px";
        document.getElementById('admin-content-wrapper').style.display = "none";
        document.getElementById('admin-separator').style.display = "none";
        document.getElementById('admin-access-btn').style.display = "block";
    };

    document.getElementById('admin-access-btn').onclick = () => {
        if (prompt("Enter Admin PIN:") === "7845") {
            adminPanelEl.style.width = "300px";
            document.getElementById('admin-content-wrapper').style.display = "block";
            document.getElementById('admin-separator').style.display = "block";
            document.getElementById('admin-access-btn').style.display = "none";
            socket.emit("adminAuth", "7845");
        }
    };

    // Shop panel event listeners
    document.getElementById('game-shop-btn').onclick = () => {
        document.getElementById('stats-panel').style.visibility = "hidden"; // Close stats if open
        document.getElementById('arsenal-panel').style.display = 'none'; // Close arsenal if open
        document.getElementById('shop-orbs-display').textContent = window.orbs_balance || 0;
        document.getElementById('shop-diamonds-display').textContent = window.user_diamond_balance || 0;
        const shopPanel = document.getElementById('shop-panel');
        shopPanel.scrollIntoView({ behavior: 'smooth', block: 'start' });
        shopPanel.focus();
        
        // Update shop items based on ownership
        if (window.purchased_weapons.peashooter) {
            const item = document.getElementById('peashooter-item');
            item.style.pointerEvents = 'none';
            item.style.opacity = '0.5';
            item.innerHTML = 'Peashooter<br>Owned';
        }
        if (window.purchased_weapons.vulcanMinigun) {
            const item = document.getElementById('vulcan-minigun-item');
            item.style.pointerEvents = 'none';
            item.style.opacity = '0.5';
            item.innerHTML = 'Vulcan Minigun<br>Owned';
        }
        if (window.purchased_weapons.laser) {
            const item = document.getElementById('laser-gun-item');
            item.style.pointerEvents = 'none';
            item.style.opacity = '0.5';
            item.innerHTML = 'Laser Gun<br>Owned';
        }
        
        document.getElementById('shop-panel').style.visibility = "visible";
    };

    document.getElementById('shop-close-x').onclick = () => {
        document.getElementById('shop-panel').style.visibility = "hidden";
    };

    // Arsenal panel event listeners
    const arsenalBtn = document.getElementById('arsenal-btn');
    if (arsenalBtn) arsenalBtn.onclick = () => {
        document.getElementById('shop-panel').style.visibility = "hidden"; // Close shop if open
        updateArsenalUI();
        const arsenalPanel = document.getElementById('arsenal-panel');
        arsenalPanel.style.display = 'block';
        arsenalPanel.scrollIntoView({ behavior: 'smooth', block: 'start' });
        arsenalPanel.focus();
    };

    document.getElementById('arsenal-close-x').onclick = () => {
        document.getElementById('arsenal-panel').style.display = 'none';
    };

    setupTransferMenu();
    fixMenuAlignment();

    // Arsenal panel - show purchased weapons
    const updateArsenalUI = () => {
        const arsenalList = document.getElementById('arsenal-weapons-list');
        const currentDisplay = document.getElementById('current-weapon-display');
        if (!arsenalList) return;
        
        arsenalList.innerHTML = '';
        if (window.player_weapon === 'rocketLauncher') window.player_weapon = null;
        currentDisplay.textContent = window.player_weapon || 'None';
        
        // Display peashooter if purchased
        if (window.purchased_weapons.peashooter) {
            const peaDiv = document.createElement('div');
            peaDiv.style.cssText = 'background:#222; padding:10px; border-radius:6px; border:1px solid #0f0; margin-bottom:8px;';
            peaDiv.innerHTML = `
                <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:8px;">
                    <span style="color:#00ff00; font-weight:bold;">🟢 PEASHOOTER</span>
                    <span style="color:#888; font-size:10px;">Lv${window.peashooter_level}</span>
                </div>
                <div style="display:flex; gap:5px;">
                    <button class="arsenal-equip-btn" data-weapon="peashooter" style="flex:1; padding:6px; background:${window.player_weapon === 'peashooter' ? '#ff9900' : '#444'}; color:white; border:none; border-radius:4px; cursor:pointer; font-weight:bold;">EQUIP</button>
                    <button class="arsenal-remove-btn" data-weapon="peashooter" style="flex:1; padding:6px; background:#666; color:white; border:none; border-radius:4px; cursor:pointer; font-weight:bold;">REMOVE</button>
                </div>
            `;
            arsenalList.appendChild(peaDiv);
        }
        
        // Display laser if purchased
        if (window.purchased_weapons.laser) {
            const laserDiv = document.createElement('div');
            laserDiv.style.cssText = 'background:#222; padding:10px; border-radius:6px; border:1px solid #ff0000; margin-bottom:8px;';
            laserDiv.innerHTML = `
                <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:8px;">
                    <span style="color:#ff0000; font-weight:bold;">🔴 LASER GUN</span>
                    <span style="color:#888; font-size:10px;">Lv${window.laser_level}</span>
                </div>
                <div style="display:flex; gap:5px;">
                    <button class="arsenal-equip-btn" data-weapon="laser" style="flex:1; padding:6px; background:${window.player_weapon === 'laser' ? '#ff9900' : '#444'}; color:white; border:none; border-radius:4px; cursor:pointer; font-weight:bold;">EQUIP</button>
                    <button class="arsenal-remove-btn" data-weapon="laser" style="flex:1; padding:6px; background:#666; color:white; border:none; border-radius:4px; cursor:pointer; font-weight:bold;">REMOVE</button>
                </div>
            `;
            arsenalList.appendChild(laserDiv);
        }

        // Display vulcan minigun if purchased
        if (window.purchased_weapons.vulcanMinigun) {
            const minigunDiv = document.createElement('div');
            minigunDiv.style.cssText = 'background:#222; padding:10px; border-radius:6px; border:1px solid #ffff00; margin-bottom:8px;';
            minigunDiv.innerHTML = `
                <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:8px;">
                    <span style="color:#ffff00; font-weight:bold;">💥 VULCAN MINIGUN</span>
                </div>
                <div style="display:flex; gap:5px;">
                    <button class="arsenal-equip-btn" data-weapon="vulcanMinigun" style="flex:1; padding:6px; background:${window.player_weapon === 'vulcanMinigun' ? '#ff9900' : '#444'}; color:white; border:none; border-radius:4px; cursor:pointer; font-weight:bold;">EQUIP</button>
                    <button class="arsenal-remove-btn" data-weapon="vulcanMinigun" style="flex:1; padding:6px; background:#666; color:white; border:none; border-radius:4px; cursor:pointer; font-weight:bold;">REMOVE</button>
                </div>
            `;
            arsenalList.appendChild(minigunDiv);
        }
        
        // Display grenade if purchased
        if (window.purchased_weapons.grenade) {
            const grenadeDiv = document.createElement('div');
            grenadeDiv.style.cssText = 'background:#222; padding:10px; border-radius:6px; border:1px solid #888; margin-bottom:8px;';
            grenadeDiv.innerHTML = `
                <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:8px;">
                    <span style="color:#aaa; font-weight:bold;">💣 GRENADE</span>
                </div>
                <div style="display:flex; gap:5px;">
                    <button class="arsenal-equip-btn" data-weapon="grenade" style="flex:1; padding:6px; background:${window.player_weapon === 'grenade' ? '#ff9900' : '#444'}; color:white; border:none; border-radius:4px; cursor:pointer; font-weight:bold;">EQUIP</button>
                    <button class="arsenal-remove-btn" data-weapon="grenade" style="flex:1; padding:6px; background:#666; color:white; border:none; border-radius:4px; cursor:pointer; font-weight:bold;">REMOVE</button>
                </div>
            `;
            if (typeof arsenalList !== 'undefined') arsenalList.appendChild(grenadeDiv);
        }
        
        if (Object.keys(window.purchased_weapons).length === 0) {
            arsenalList.innerHTML = '<div style="padding:15px; text-align:center; color:#888;">No weapons purchased yet</div>';
        }

        // Add event listeners for the buttons
        document.querySelectorAll('.arsenal-equip-btn').forEach(btn => {
            btn.onclick = () => {
                const weapon = btn.getAttribute('data-weapon');
                window.player_weapon = weapon;
                if (weapon === 'peashooter') {
                    window.activeLaser = null;
                }
                document.getElementById('arsenal-panel').style.display = 'none';
                updateArsenalUI();
            };
        });

        document.querySelectorAll('.arsenal-remove-btn').forEach(btn => {
            btn.onclick = () => {
                const weapon = btn.getAttribute('data-weapon');
                delete window.purchased_weapons[weapon];
                if (window.player_weapon === weapon) {
                    window.player_weapon = null;
                }
                // Re-enable shop item
                const itemId = weapon === 'peashooter' ? 'peashooter-item' : weapon === 'laser' ? 'laser-gun-item' : weapon === 'grenade' ? 'grenade-item' : 'vulcan-minigun-item';
                const item = document.getElementById(itemId);
                if (item) {
                    item.style.pointerEvents = 'auto';
                    item.style.opacity = '1';
                    item.innerHTML = weapon === 'peashooter' 
                        ? '<span style="font-size:20px;">🔫</span><br>Peashooter<br>500 Orbs'
                        : weapon === 'laser'
                        ? '<span style="font-size:20px;">⚡🔴</span><br>Laser Gun<br>1000 Orbs'
                        : weapon === 'grenade'
                        ? '<span style="font-size:20px;">💣</span><br>Grenade<br>800 Orbs'
                        : weapon === 'vulcanMinigun'
                        ? '<span style="font-size:20px;">🔫💥</span><br>Vulcan Minigun<br>5000 Orbs' : '';
                }
                updateArsenalUI();
            };
        });
    };

    // Placeholder for other buttons
    document.getElementById('mods-btn').onclick = () => {
        alert("Mods panel coming soon!");
    };

    document.getElementById('info-btn').onclick = () => {
        showNotification("Mods panel coming soon!", 'info', '🛠️');
    };

    // Peashooter purchase
    document.getElementById('peashooter-item').onclick = () => {
        if (typeof window.orbs_balance !== 'undefined' && window.orbs_balance >= 500) {
            window.orbs_balance -= 500; // Changed alert to showNotification
            document.getElementById('shop-orbs-display').textContent = window.orbs_balance || 0;
            // Add to arsenal
            if (!window.purchased_weapons.peashooter) {
                window.purchased_weapons.peashooter = true;
                window.player_weapon = "peashooter";
                alert("Peashooter purchased! Use right-click or space to shoot.");
                updateManualControls();
                updateArsenalUI(); // Update arsenal display
                saveGameData(); // Save progress
                // Disable the item to prevent re-purchase
                const item = document.getElementById('peashooter-item');
                item.style.pointerEvents = 'none';
                item.style.opacity = '0.5';
                item.innerHTML = 'Peashooter<br>Owned';
            } else {
                showNotification("You already own the Peashooter! Use the Arsenal to equip it.", 'info', '🔫');
                window.orbs_balance += 500; // Refund
                return;
            }
            
            // Add upgrade
            const upgradesContainer = document.getElementById('upgrades-container');
            if (upgradesContainer && !document.getElementById('peashooter-upgrade')) {
                const upgradeHTML = `<div class="shop-item" id="peashooter-upgrade" style="background:#333; padding:10px; border-radius:8px; text-align:center; border:1px solid #555; cursor:pointer;"><span style="font-size:20px;">⚡</span><br>Fire Rate<br>${window.peashooterUpgradeCost} Orbs</div>`;
                upgradesContainer.insertAdjacentHTML('beforeend', upgradeHTML);
                // Add onclick
                document.getElementById('peashooter-upgrade').onclick = () => {
                    if (typeof window.orbs_balance !== 'undefined' && window.orbs_balance >= window.peashooterUpgradeCost) {
                        window.orbs_balance -= window.peashooterUpgradeCost;
                        document.getElementById('shop-orbs-display').textContent = window.orbs_balance || 0;
                        window.peashooter_level++;
                        window.peashooterUpgradeCost = Math.round(window.peashooterUpgradeCost * 1.2);
                        // Update fire rate: base 3 shots/sec, +1.5 per level
                        const newRate = (window.peashooterBaseFireRate || 3) + window.peashooter_level * 1.5; // Changed alert to showNotification
                        alert(`Fire rate upgraded! Now ${newRate} shots/second.`);
                        saveGameData(); // Save progress
                        // Update the display
                        document.getElementById('peashooter-upgrade').innerHTML = `<span style="font-size:20px;">⚡</span><br>Fire Rate<br>${window.peashooterUpgradeCost} Orbs`;
                    } else {
                        alert("Not enough orbs!");
                    }
                };
            }
        } else {
            showNotification("Not enough orbs! Need 500 orbs.", 'warning', '💰');
        }
    };

    // Vulcan Minigun purchase
    document.getElementById('vulcan-minigun-item').onclick = () => {
        if (typeof window.orbs_balance !== 'undefined' && window.orbs_balance >= 5000) {
            window.orbs_balance -= 5000;
            document.getElementById('shop-orbs-display').textContent = window.orbs_balance || 0;
            // Add to arsenal
            if (!window.purchased_weapons.vulcanMinigun) {
                window.purchased_weapons.vulcanMinigun = true;
                window.player_weapon = "vulcanMinigun";
                showNotification("Vulcan Minigun purchased! High fire rate with spread.", 'success', '💥');
                updateManualControls();
                updateArsenalUI(); // Update arsenal display
                saveGameData(); // Save progress
                // Disable the item to prevent re-purchase
                const item = document.getElementById('vulcan-minigun-item');
                item.style.pointerEvents = 'none';
                item.style.opacity = '0.5';
                item.innerHTML = 'Vulcan Minigun<br>Owned';

                // Add upgrade // Changed alert to showNotification
                const upgradesContainer = document.getElementById('upgrades-container');
                if (upgradesContainer && !document.getElementById('vulcan-upgrade')) {
                    const upgradeHTML = `<div class="shop-item" id="vulcan-upgrade" style="background:#333; padding:10px; border-radius:8px; text-align:center; border:1px solid #555; cursor:pointer;"><span style="font-size:20px;">⚡</span><br>Vulcan Rate<br>${window.vulcanUpgradeCost} Orbs</div>`;
                    upgradesContainer.insertAdjacentHTML('beforeend', upgradeHTML);
                    
                    document.getElementById('vulcan-upgrade').onclick = () => {
                        if (typeof window.orbs_balance !== 'undefined' && window.orbs_balance >= window.vulcanUpgradeCost) {
                            window.orbs_balance -= window.vulcanUpgradeCost;
                            document.getElementById('shop-orbs-display').textContent = window.orbs_balance || 0;
                            window.vulcan_level++;
                            window.vulcanUpgradeCost = Math.round(window.vulcanUpgradeCost * 1.5);
                            
                            // Update base fire rate
                            window.vulcanMinigunBaseFireRate += 2; // Changed alert to showNotification
                            alert(`Vulcan systems enhanced! Fire rate increased.`);
                            saveGameData();
                            document.getElementById('vulcan-upgrade').innerHTML = `<span style="font-size:20px;">⚡</span><br>Vulcan Rate<br>${window.vulcanUpgradeCost} Orbs`;
                        } else {
                            alert("Insufficient Orbs for Vulcan upgrade!");
                        }
                    };
                }
            } else { // Changed alert to showNotification
                alert("You already own the Vulcan Minigun! Use the Arsenal to equip it.");
                window.orbs_balance += 5000; // Refund
                return;
            }
        } else { // Changed alert to showNotification
            showNotification("Not enough orbs! Need 5000 orbs.", 'warning', '💰');
        }
    };

    // Grenade purchase
    document.getElementById('grenade-item').onclick = () => {
        if (typeof window.orbs_balance !== 'undefined' && window.orbs_balance >= 800) {
            window.orbs_balance -= 800;
            document.getElementById('shop-orbs-display').textContent = window.orbs_balance || 0;
            if (!window.purchased_weapons.grenade) {
                window.purchased_weapons.grenade = true; // Changed alert to showNotification
                window.player_weapon = "grenade";
                alert("Grenades purchased! Caution: High yield explosives.");
                updateArsenalUI();
                saveGameData();
                const item = document.getElementById('grenade-item');
                item.style.pointerEvents = 'none';
                item.style.opacity = '0.5';
                item.innerHTML = 'Grenade<br>Owned';
            } else {
                showNotification("You already own Grenades!", 'info', '💣');
                window.orbs_balance += 800;
            }
        } else { showNotification("Not enough orbs! Need 800 orbs.", 'warning', '💰'); }
    };

    // Laser gun purchase
    document.getElementById('laser-gun-item').onclick = () => {
        if (typeof window.orbs_balance !== 'undefined' && window.orbs_balance >= 1000) {
            window.orbs_balance -= 1000;
            document.getElementById('shop-orbs-display').textContent = window.orbs_balance || 0;
            // Add to arsenal
            if (!window.purchased_weapons.laser) { // Changed alert to showNotification
                window.purchased_weapons.laser = true;
                window.player_weapon = "laser";
                alert("Laser Gun purchased! Use right-click or space to shoot.");
                updateManualControls();
                updateArsenalUI(); // Update arsenal display
                // Disable the item to prevent re-purchase
                const item = document.getElementById('laser-gun-item');
                item.style.pointerEvents = 'none';
                item.style.opacity = '0.5';
                item.innerHTML = 'Laser Gun<br>Owned';
            } else {
                showNotification("You already own the Laser Gun! Use the Arsenal to equip it.", 'info', '⚡');
                window.orbs_balance += 1000; // Refund
                return;
            }
            
            // Add upgrade
            const upgradesContainer = document.getElementById('upgrades-container');
            if (upgradesContainer && !document.getElementById('laser-upgrade')) {
                const upgradeHTML = `<div class="shop-item" id="laser-upgrade" style="background:#333; padding:10px; border-radius:8px; text-align:center; border:1px solid #555; cursor:pointer;"><span style="font-size:20px;">🔥</span><br>Power<br>${window.laserUpgradeCost} Orbs</div>`;
                upgradesContainer.insertAdjacentHTML('beforeend', upgradeHTML);
                // Add onclick
                document.getElementById('laser-upgrade').onclick = () => {
                    if (typeof window.orbs_balance !== 'undefined' && window.orbs_balance >= window.laserUpgradeCost) {
                        window.orbs_balance -= window.laserUpgradeCost;
                        document.getElementById('shop-orbs-display').textContent = window.orbs_balance || 0;
                        window.laser_level++;
                        window.laserUpgradeCost = Math.round(window.laserUpgradeCost * 1.2);
                        const newPower = (window.laserGunBasePower || 1) * (1 + window.laser_level * 0.5);
                        showNotification(`Laser power upgraded! Now ${newPower.toFixed(1)}x stronger.`, 'success', '⚡');
                        // Update the display
                        document.getElementById('laser-upgrade').innerHTML = `<span style="font-size:20px;">🔥</span><br>Power<br>${window.laserUpgradeCost} Orbs`;
                    } else {
                        alert("Not enough orbs!");
                    }
                };
            }
        } else {
            showNotification("Not enough orbs! Need 1000 orbs.", 'warning', '💰');
        }
    };

    // Shield purchase (consumable)
    document.getElementById('shield-item').onclick = () => {
        if (typeof window.orbs_balance !== 'undefined' && window.orbs_balance >= 750) {
            window.orbs_balance -= 750;
            document.getElementById('shop-orbs-display').textContent = window.orbs_balance || 0;
            window.playerShield = 5; // 5 hits
            if (socket && socket.connected) socket.emit("updateShield", 5); // Changed alert to showNotification
            showNotification("Shield systems operational! 5 charges loaded.", 'success', '🛡️');
            saveGameData(); // Save progress // Changed alert to showNotification
        } else {
            alert("Not enough orbs! Need 750 orbs.");
        }
    };

    // Speed Boost purchase (consumable)
    document.getElementById('speed-boost-item').onclick = () => {
        if (typeof window.orbs_balance !== 'undefined' && window.orbs_balance >= 300) {
            window.orbs_balance -= 300;
            document.getElementById('shop-orbs-display').textContent = window.orbs_balance || 0;
            // Activate speed boost for 20 seconds
            window.speedBoost = true;
            window.speedBoostEndTime = Date.now() + 20000; // Changed alert to showNotification
            showNotification("Speed Boost activated! Move faster for 20 seconds.", 'success', '💨');
            saveGameData(); // Save progress // Changed alert to showNotification
        } else {
            alert("Not enough orbs! Need 300 orbs.");
        }
    };

    // Orb Magnet purchase (consumable)
    document.getElementById('orb-magnet-item').onclick = () => {
        if (typeof window.orbs_balance !== 'undefined' && window.orbs_balance >= 600) {
            window.orbs_balance -= 600;
            document.getElementById('shop-orbs-display').textContent = window.orbs_balance || 0;
            // Activate orb magnet for 45 seconds
            window.orbMagnet = true;
            window.orbMagnetEndTime = Date.now() + 45000; // Changed alert to showNotification
            showNotification("Orb Magnet activated! Orbs are attracted to you for 45 seconds.", 'success', '🧲');
            saveGameData(); // Save progress // Changed alert to showNotification
        } else {
            alert("Not enough orbs! Need 600 orbs.");
        }
    };

    // Health Pack purchase (consumable)
    document.getElementById('health-pack-item').onclick = () => {
        if (typeof window.orbs_balance !== 'undefined' && window.orbs_balance >= 400) {
            window.orbs_balance -= 400;
            document.getElementById('shop-orbs-display').textContent = window.orbs_balance || 0;
            // Restore health
            if (window.playerHealth < 5) {
                window.playerHealth = Math.min(5, window.playerHealth + 2);
                showNotification("Health Pack used! Health restored.", 'success', '❤️');
                saveGameData(); // Save progress // Changed alert to showNotification
            } else {
                showNotification("Health is already full!", 'info', '❤️');
                window.orbs_balance += 400; // Refund
            } // Changed alert to showNotification
        } else {
            alert("Not enough orbs! Need 400 orbs.");
        }
    };

    // Shooting controls
    function shootPeashooter() {
        if (window.player_weapon === "peashooter" || window.player_weapon === "vulcanMinigun") {
            let rate = window.peashooterBaseFireRate || 3;
            if (window.player_weapon === "vulcanMinigun") {
                rate = window.vulcanMinigunBaseFireRate || 15;
                    playVulcanSound();
            } else {
                rate += window.peashooter_level * 1.5;
            }
            const cooldown = 1000 / rate;
            const now = Date.now();
            if (now - window.lastShotTime < cooldown) return;
            window.lastShotTime = now;
            // Create a projectile
            const originY = y_pos - 1.5 * radius;
            const angle = window.aimAngle || (window.playerFacingDir === -1 ? Math.PI : 0);
            let vx = Math.cos(angle) * 10;
            let vy = Math.sin(angle) * 10;
            if (window.player_weapon === "vulcanMinigun") {
                // Add spread: random angle within 30 degrees
                const spreadAngle = (Math.random() - 0.5) * Math.PI / 6; // ±30 degrees
                const cos = Math.cos(spreadAngle);
                const sin = Math.sin(spreadAngle);
                const newVx = vx * cos - vy * sin;
                const newVy = vx * sin + vy * cos;
                vx = newVx;
                vy = newVy;
            }
            const projectile = {
                x: x_pos,
                y: originY,
                vx: vx,
                vy: vy,
                life: 100,
                id: Date.now() + Math.random(), // Unique ID for multiplayer sync
                ownerId: socket.id // Track who fired it
            };
            if (!window.projectiles) window.projectiles = [];
            window.projectiles.push(projectile);
            
            // Send to server for multiplayer visibility
            socket.emit("projectileFired", {
                id: projectile.id,
                x: projectile.x,
                y: projectile.y,
                vx: projectile.vx,
                vy: projectile.vy,
                life: projectile.life,
                type: "peashooter",
                ownerId: socket.id
            });
            playPeashooterSound();
        }
    }

    function shootGrenade() {
        const cooldown = 1500;
        const now = Date.now();
        if (now - window.lastShotTime < cooldown) return;
        window.lastShotTime = now;

        const projectile = {
            x: x_pos,
            y: y_pos - 1.5 * radius,
            vx: Math.cos(window.aimAngle || (window.playerFacingDir === -1 ? Math.PI : 0)) * 6,
            vy: Math.sin(window.aimAngle || 0) * 6,
            life: 120,
            type: "grenade",
            id: Date.now() + Math.random(),
            ownerId: socket.id
        };
        if (!window.projectiles) window.projectiles = [];
        window.projectiles.push(projectile);
        
        if (socket && socket.connected) {
            socket.emit("projectileFired", { ...projectile });
        }
    }

    // Explosion handler for grenades
    function triggerExplosion(expX, expY, radius) {
        if (!blocks_storage) return;
        
        // Create explosion effect
        if (!window.explosions) window.explosions = [];
        window.explosions.push({
            x: expX,
            y: expY,
            radius: radius,
            maxRadius: radius * 1.5,
            life: 30,
            maxLife: 30
        });
        
        // Damage all blocks in radius
        const protectedFromExplosion = ["void", "whitehole", "portal", "brick_wall", "brick_backwall", "door", "trapdoor", "window", "torch", "campfire", "inherited_texture"];
        for (let b of blocks_storage) {
            if (deadBlocks.has(b.id)) continue;
            // DEACTIVATED: Grenades no longer destroy the world environment to ensure only click-removal works
        }
        
        // Create shockwave animation
        playExplosionSound();
        window.screenShake = 10;
        
        // Emit to server
        if (socket && socket.connected) {
            socket.emit("grenadeExplosion", { x: expX, y: expY, radius: radius });
        }
    }

    function playExplosionSound() {
        // Create audio context if needed
        try {
            if (!window.audioContext) window.audioContext = new (window.AudioContext || window.webkitAudioContext)();
            const ctx = window.audioContext;
            if (ctx.state === 'suspended') ctx.resume();
            
            const now = ctx.currentTime;
            const osc = ctx.createOscillator();
            const gain = ctx.createGain();
            
            osc.connect(gain);
            gain.connect(ctx.destination);
            
            osc.type = 'sine';
            osc.frequency.setValueAtTime(150, now);
            osc.frequency.exponentialRampToValueAtTime(40, now + 0.3);
            
            gain.gain.setValueAtTime(0.3, now);
            gain.gain.exponentialRampToValueAtTime(0.01, now + 0.3);
            
            osc.start(now);
            osc.stop(now + 0.3);
        } catch(e) {
            // Audio not supported
        }
    }

    function shootLaser() {
        if (window.player_weapon !== "laser") return;
        
        if (window.isFiringLaser && window.playerDirection) {
            // Maintain continuous laser beam
            if (!window.activeLaser) {
                // Initial laser creation
                window.activeLaser = {
                    x: x_pos,
                    y: y_pos - 1.5 * radius,
                    vx: Math.cos(window.aimAngle || (window.playerFacingDir === -1 ? Math.PI : 0)) * 15,
                    vy: Math.sin(window.aimAngle || 0) * 15,
                    life: 100,
                    maxLife: 100,
                    type: 'laser',
                    power: (window.laserGunBasePower || 1) * (1 + window.laser_level * 0.5),
                    originX: x_pos,
                    originY: y_pos - 1.5 * radius,
                    isActive: true,
                    id: Date.now() + Math.random(), // Unique ID for multiplayer sync
                    ownerId: socket.id // Track who fired it
                };
                if (!window.projectiles) window.projectiles = [];
                window.projectiles.push(window.activeLaser);
                
                // Send to server for multiplayer visibility
                socket.emit("projectileFired", {
                    id: window.activeLaser.id,
                    x: window.activeLaser.x,
                    y: window.activeLaser.y,
                    vx: window.activeLaser.vx,
                    vy: window.activeLaser.vy,
                    life: window.activeLaser.life,
                    maxLife: window.activeLaser.maxLife,
                    type: "laser",
                    power: window.activeLaser.power,
                    originX: window.activeLaser.originX,
                    originY: window.activeLaser.originY,
                    isActive: true,
                    ownerId: socket.id
                });
                playLaserSound(true); // Start continuous sound
            } else {
                // Update laser position to follow player
                const angle = window.aimAngle || (window.playerFacingDir === -1 ? Math.PI : 0);
                window.activeLaser.originX = x_pos;
                window.activeLaser.originY = y_pos - 1.5 * radius;
                window.activeLaser.vx = Math.cos(angle) * 15;
                window.activeLaser.vy = Math.sin(angle) * 15;
                window.activeLaser.x = window.activeLaser.originX + Math.cos(angle) * 20;
                window.activeLaser.y = window.activeLaser.originY + Math.sin(angle) * 20;
                window.activeLaser.life = window.activeLaser.maxLife; // Reset life to keep it alive
                window.activeLaser.isActive = true;
                
                // Send laser update to server
                socket.emit("projectileUpdate", {
                    id: window.activeLaser.id,
                    x: window.activeLaser.x,
                    y: window.activeLaser.y,
                    vx: window.activeLaser.vx,
                    vy: window.activeLaser.vy,
                    originX: window.activeLaser.originX,
                    originY: window.activeLaser.originY,
                    isActive: true,
                    ownerId: socket.id
                });
            }
        } else {
            // Stop laser when fire button released
            if (window.activeLaser) {
                // Stop the laser sound
                playLaserSound(false);
                
                // Send laser deactivation to server
                socket.emit("projectileUpdate", {
                    id: window.activeLaser.id,
                    isActive: false,
                    ownerId: socket.id
                });
                
                // Immediately remove laser from projectiles array
                if (window.projectiles) {
                    window.projectiles = window.projectiles.filter(p => p !== window.activeLaser);
                }
                window.activeLaser = null;
            }
        }
    }

    function shootWeapon() {
        if (window.player_weapon === 'laser') {
            window.isFiringLaser = true;
            playLaserSound(true); // Start continuous sound
            shootLaser();
        } else if (window.player_weapon === "grenade") {
            shootGrenade();
        } else if (window.player_weapon === "peashooter" || window.player_weapon === "vulcanMinigun") {
            shootPeashooter();
        }
    }

    // Update manual controls to show shoot button always
    function updateManualControls() {
        const shootBtn = document.getElementById('shoot-key');
        if (shootBtn) {
            shootBtn.style.display = 'block';
        }
    }

    document.getElementById('mods-btn').onclick = () => {
        alert("Mods panel coming soon!");
    };


    document.getElementById('info-btn').onclick = () => {
        alert("Info panel coming soon!");
    };


    // Configs panel
    const configsHTML = `
        <div id="configs-panel" tabindex="-1" style="position:absolute; top:50px; left:50px; width:300px; background:linear-gradient(145deg, #1a1a1a, #050505); color:white; padding:20px; border-radius:12px; font-family:monospace; z-index:999999; font-size:13px; border: 2px solid #00ff00; box-shadow: 0 0 25px rgba(0,255,0,0.3); display:none; cursor: move;">
            <div id="configs-close-x" style="position:absolute; top:8px; right:12px; cursor:pointer; color:#ff4444; font-weight:bold; font-size:18px;">×</div>
            <h4 style="margin-top:0; color:#00ff00; text-align:center; letter-spacing:1px; text-transform:uppercase; border-bottom:1px solid #00ff00; padding-bottom:10px;">Configurations</h4>
            <div style="margin-top:15px; display:flex; justify-content:space-between; align-items:center; background:#222; padding:10px; border-radius:8px; border:1px solid #444;">
                <label style="color:#0f0; font-weight:bold;">SHOW WORLD GRID</label>
                <input type="checkbox" id="input-show-grid" style="width:18px; height:18px; cursor:pointer;">
            </div>
            <div style="margin-top:10px; display:flex; justify-content:space-between; align-items:center; background:#222; padding:10px; border-radius:8px; border:1px solid #00aaff;">
                <label style="color:#00aaff; font-weight:bold;">JOYSTICK MODE</label>
                <input type="checkbox" id="input-joystick-mode" style="width:18px; height:18px; cursor:pointer;">
            </div>
            <div style="margin-top:10px; display:flex; justify-content:space-between; align-items:center; background:#222; padding:10px; border-radius:8px; border:1px solid #ffdd00;">
                <label style="color:#ffdd00; font-weight:bold;">MANUAL ARROW CONTROLS</label>
                <input type="checkbox" id="input-manual-arrows" style="width:18px; height:18px; cursor:pointer;">
            </div>
            <div style="margin-top:10px; display:flex; justify-content:space-between; align-items:center; background:#222; padding:10px; border-radius:8px; border:1px solid #ff4444;">
                <label style="color:#ff4444; font-weight:bold;">LOW DETAIL MODE</label>
                <input type="checkbox" id="input-low-detail" style="width:18px; height:18px; cursor:pointer;">
            </div>
        </div>
    `;
    canvas_panel.insertAdjacentHTML('beforeend', configsHTML);
    const configsPanelEl = document.getElementById("configs-panel");
    if (configsPanelEl) makeDraggable(configsPanelEl);

    // --- CHAT SYSTEM UI INJECTION (TOP LEVEL) ---
    const oldChat = document.getElementById("game-chat-window");
    if (oldChat) oldChat.remove();

    const chatHTML = `
        <div id="game-chat-window" tabindex="-1" style="position:fixed; bottom:140px; left:20px; width:340px; height:350px; background:rgba(10,10,10,0.98); color:white; border-radius:12px; font-family:monospace; z-index:2000000; font-size:12px; border: 2px solid #00ffff; box-shadow: 0 10px 50px rgba(0,0,0,1); display:none; flex-direction:column; backdrop-filter: blur(15px); cursor: move; overflow: hidden;">
            <div id="chat-header" style="background:linear-gradient(90deg, #004444, #000); padding:8px; border-top-left-radius:7px; border-top-right-radius:7px; display:flex; justify-content:space-between; align-items:center; border-bottom:1px solid #00ffff;">
                <span style="color:#00ffff; font-weight:bold; letter-spacing:1px; pointer-events:none;">🛰️ SYSTEM COMM-LINK</span>
                <div id="chat-close-x" style="cursor:pointer; color:#ff4444; font-weight:bold; font-size:14px;">[X]</div>
            </div>
            <div id="game-comms-messages" style="flex: 1; overflow-y: auto; padding: 15px; background: rgba(0,0,0,0.4); display: flex; flex-direction: column; min-height: 0;"></div>
            <div style="padding:12px; border-top:1px solid #333; display:flex; gap:8px; background: #0a0a0a;">
                <input type="text" id="chat-input-field" placeholder="TYPE MESSAGE..." style="flex:1; background:#000; border:1px solid #00ffff; color:#00ff00; padding:12px; border-radius:6px; outline:none; font-family:monospace; font-size:13px;">
                <button id="chat-send-btn" style="background:#00ffff; color:#000; border:none; padding:0 20px; border-radius:6px; cursor:pointer; font-weight:bold; text-transform:uppercase;">SEND</button>
            </div>
        </div>
    `;

    document.body.insertAdjacentHTML('beforeend', chatHTML);
    const chatWindowEl = document.getElementById("game-chat-window");
    if (chatWindowEl) makeDraggable(chatWindowEl);

    const sendMsg = () => {
        const inp = document.getElementById('chat-input-field');
        const text = inp.value.trim();
        if (text && socket && socket.connected) {
            socket.emit("sendMessage", text);
            inp.value = '';
        } else if (!socket || !socket.connected) {
            const chatBox = document.getElementById('game-comms-messages');
            if (chatBox) {
                chatBox.innerHTML += `<div style="color:#ff4444; font-size:10px; margin:5px 0;">🔴 OFFLINE: MESSAGE FAILED TO ROUTE</div>`;
            }
        }
    };

    document.getElementById('game-chat-btn').onclick = () => {
        const win = document.getElementById('game-chat-window');
        win.style.display = win.style.display === 'none' ? 'flex' : 'none';
        if (win.style.display === 'flex') {
            win.scrollIntoView({ behavior: 'smooth', block: 'start' });
            win.focus();
            document.getElementById('chat-input-field').focus();
        }
    };

    document.getElementById('chat-close-x').onclick = () => document.getElementById('game-chat-window').style.display = 'none';
    document.getElementById('chat-send-btn').onclick = sendMsg;
    document.getElementById('chat-input-field').onkeydown = (e) => { if (e.key === 'Enter') sendMsg(); };

    const configsMenuBtn = document.getElementById('configs-menu-btn');
    if (configsMenuBtn) configsMenuBtn.onclick = () => {
        const isOpening = configsPanelEl.style.display !== 'block';
        configsPanelEl.style.display = isOpening ? 'block' : 'none';
        if (isOpening) {
            configsPanelEl.scrollIntoView({ behavior: 'smooth', block: 'start' });
            configsPanelEl.focus();
        }
        buildPanelEl.style.display = 'none';
        transferPanelEl.style.display = 'none';
            window.selectedBuildBlock = null;
        document.getElementById('input-show-grid').checked = settings.showGrid;
        document.getElementById('input-joystick-mode').checked = window.joystickMode;
        document.getElementById('input-manual-arrows').checked = document.querySelector('[data-arrow-control="true"]').style.display === 'flex';
        document.getElementById('input-low-detail').checked = settings.lowDetail;
    };
    
    // --- JOYSTICK LOGIC ---
    const handleJoystickMove = (clientX, clientY) => {
        if (!window.joystickData.active) return;
        const joystickPanel = document.getElementById('joystick-panel');
        const joystickHandle = document.getElementById('joystick-handle');
        if (!joystickPanel || !joystickHandle) return;
        const rect = joystickPanel.getBoundingClientRect();
        const centerX = rect.left + rect.width / 2;
        const centerY = rect.top + rect.height / 2;
        
        let dx = clientX - centerX;
        let dy = clientY - centerY;
        const distance = Math.min(50, Math.hypot(dx, dy));
        const angle = Math.atan2(dy, dx);
        
        window.joystickData.angle = angle;
        window.joystickData.distance = distance;
        
        const handleX = Math.cos(angle) * distance;
        const handleY = Math.sin(angle) * distance;
        joystickHandle.style.transform = `translate(calc(-50% + ${handleX}px), calc(-50% + ${handleY}px))`;
    };

    const jp = document.getElementById('joystick-panel');
    const jh = document.getElementById('joystick-handle');

    if (jp) jp.onmousedown = (e) => { window.joystickData.active = true; handleJoystickMove(e.clientX, e.clientY); };
    window.addEventListener('mousemove', (e) => handleJoystickMove(e.clientX, e.clientY));
    window.addEventListener('mouseup', () => {
        window.joystickData.active = false;
        if (jh) jh.style.transform = `translate(-50%, -50%)`;
    });

    if (jp) jp.ontouchstart = (e) => {
        e.preventDefault();
        window.joystickData.active = true;
        handleJoystickMove(e.touches[0].clientX, e.touches[0].clientY);
    };
    if (jp) jp.ontouchmove = (e) => {
        e.preventDefault();
        handleJoystickMove(e.touches[0].clientX, e.touches[0].clientY);
    };
    if (jp) jp.ontouchend = () => {
        window.joystickData.active = false;
        if (jh) jh.style.transform = `translate(-50%, -50%)`;
    };

    document.getElementById('configs-close-x').onclick = () => {
        configsPanelEl.style.display = 'none';
    };

    document.getElementById('input-show-grid').onchange = (e) => {
        settings.showGrid = e.target.checked;
    };
    document.getElementById('input-joystick-mode').onchange = (e) => {
        if (e.target.checked && document.getElementById('input-manual-arrows').checked) {
            showNotification("CALIBRATION CONFLICT: Joystick Mode cannot be activated while Manual Arrow Controls are enabled. Please disable Arrows first.", 'warning', '⚠️');
            e.target.checked = false;
            return;
        }
        window.joystickMode = e.target.checked;
        const joystickPanel = document.getElementById('joystick-panel');
        const arrowControls = document.querySelectorAll('[data-arrow-control="true"]');
        
        if (window.joystickMode) {
            joystickPanel.style.display = 'flex';
            arrowControls.forEach(el => el.style.display = 'none');
        } else {
            joystickPanel.style.display = 'none';
            arrowControls.forEach(el => el.style.display = 'flex');
        }
    };

    document.getElementById('input-low-detail').onchange = (e) => {
        if (e.target.checked) { // Changed alert to showNotification
            alert("LOW DETAIL MODE ACTIVATED:\n\nThis will completely disable 3D depth-face rendering for all blocks. \n\nPerformance Impact: Significant FPS boost on low-end devices by reducing draw calls and geometry calculations. \n\nVisual Impact: The world will appear as a flat 2D grid.");
        }
        settings.lowDetail = e.target.checked;
        saveGameData();
    };

    document.getElementById('input-manual-arrows').onchange = (e) => {
        if (e.target.checked && window.joystickMode) {
            showNotification("CALIBRATION CONFLICT: Manual Arrow Controls cannot be activated while Joystick Mode is enabled. Please disable Joystick first.", 'warning', '⚠️');
            e.target.checked = false;
            return;
        }
        const arrowControls = document.querySelectorAll('[data-arrow-control="true"]');
        if (e.target.checked) {
            arrowControls.forEach(el => el.style.display = 'flex');
        } else {
            arrowControls.forEach(el => el.style.display = 'none');
        }
    };

    const deployChanges = () => {
        settings.v = parseInt(document.getElementById('num-v').value) || 6;
        settings.solidChance = (parseInt(document.getElementById('num-solid').value) || 0) / 100;
        let dVal = Math.max(2, parseInt(document.getElementById('num-diamond').value) || 800);
        settings.diamondChance = 1 / dVal;
        let tVal = Math.max(2, parseInt(document.getElementById('num-tycoon').value) || 300);
        settings.tycoonChance = 1 / tVal;
        settings.bombChance = (parseInt(document.getElementById('num-bomb').value) || 3) / 100;
        let oVal = Math.max(2, parseInt(document.getElementById('num-orb').value) || 250);
        settings.orbChance = 1 / oVal;
        settings.healingChance = 1 / (parseInt(document.getElementById('num-heal-prob').value) || 450);
        settings.maxHealth = parseInt(document.getElementById('num-max-health').value) || 5;
        settings.orbReward = parseInt(document.getElementById('num-orb-reward').value) || 2;
        let pVal = Math.max(2, parseInt(document.getElementById('num-portal-prob').value) || 700);
        settings.portalChance = 1 / pVal;
        settings.voidChance = 1 / (parseInt(document.getElementById('num-void-prob').value) || 4000);
        settings.whiteHoleChance = 1 / (parseInt(document.getElementById('num-whitehole-prob').value) || 5000);
        settings.brickStructureChance = Math.max(0, parseFloat(document.getElementById('num-brick-chance').value) || 0.2) / 100;
        window.peashooterBaseFireRate = parseFloat(document.getElementById('num-peashooter-rate').value) || 3;
        window.vulcanMinigunBaseFireRate = parseFloat(document.getElementById('num-vulcan-rate').value) || 15;
        window.laserGunBasePower = parseFloat(document.getElementById('num-laser-power').value) || 1;
        settings.manualCash = parseFloat(document.getElementById('num-manual-cash').value) || 0;
        settings.godMode = document.getElementById('input-god').checked;
        settings.phase = document.getElementById('input-phase').checked;
        settings.clearWorld = document.getElementById('input-clear-world').checked;
        settings.showGrid = document.getElementById('input-show-grid').checked;
        window.playerHealth = Math.min(window.playerHealth, settings.maxHealth);
        radius = parseInt(document.getElementById('num-size').value) || 8;
        generate(); 
    };

    document.getElementById('apply-settings').onclick = deployChanges;

    document.getElementById('default-settings').onclick = () => {
        syncInputs('v', 3); syncInputs('solid', 4); syncInputs('diamond', 1200);
        syncInputs('tycoon', 600); syncInputs('bomb', 1.5); syncInputs('orb', 400); syncInputs('orb-reward', 2); syncInputs('size', 8); 
        syncInputs('brick-chance', 0.2); syncInputs('portal-prob', 2500);
        syncInputs('void-prob', 4000); syncInputs('whitehole-prob', 5000);
        document.getElementById('num-manual-cash').value = 0;
        document.getElementById('input-god').checked = false;
        document.getElementById('input-phase').checked = false;
        document.getElementById('input-clear-world').checked = false;
        document.getElementById('input-manual-arrows').checked = false;
        document.querySelectorAll('[data-arrow-control="true"]').forEach(el => el.style.display = 'none');

        document.getElementById('input-show-grid').checked = false; // Default off
        // Note: Night mode is now server-controlled, checkbox is disabled
        deployChanges();
    };

    // --- 8. WORLD GENERATION ---
    function generateBrickHouse(gx, gy, hasBasement, totalHeight) {
        const brickColor = "#8b3a3a";
        const floorY = 6;
        const windowPositions = new Set(["2,2", "4,2"]); // Moved left window right, right window left
        const torchPositions = new Set(["2,3", "4,3"]);
        const windowTorchPos = "3,2"; // Torch between windows
        const campfirePosition = hasBasement ? "3,8" : "3,5";
        const chestPosition = hasBasement ? "4,8" : "4,4";
        const centerFloorTrapdoor = "3,6"; // Center of floor with trapdoor
        const floorTorchPos = "3,7"; // Floor-level torch (below trapdoor)
        
        // Door hole positions - RIGHT side only (x=6)
        // LEFT side (x=0) is filled solid (no door holes)
        const doorHoleRight = new Set(["6,2", "6,3"]);

        // FIRST: Clear all terrain blocks in the house footprint to prevent flickering
        for (let dy = 0; dy < totalHeight; dy++) {
            for (let dx = 0; dx < 7; dx++) {
                const clearKey = `${gx + dx},${gy + dy}`;
                blocks_storage = blocks_storage.filter(b => b.id !== clearKey);
                deadBlocks.add(clearKey);
                activeChunks.delete(clearKey);
            }
        }

        // THEN: Place the house blocks
        for (let dy = 0; dy < totalHeight; dy++) {
            for (let dx = 0; dx < 7; dx++) {
                const structKey = `${gx + dx},${gy + dy}`;
                const posKey = `${dx},${dy}`;
                let blockType = "brick_backwall";
                let isSolid = false;
                let color = brickColor;
                let state, items;

                // Skip blocks in RIGHT door holes only (will place doors there instead)
                if (doorHoleRight.has(posKey)) {
                    continue;
                }
                
                // Skip center floor block ONLY if basement exists (will place trapdoor there)
                // If no basement, this space will be filled with brick
                if (posKey === centerFloorTrapdoor && hasBasement) {
                    continue;
                }
                
                // Skip floor torch position if basement exists (will place torch below trapdoor)
                if (posKey === floorTorchPos && hasBasement) {
                    continue;
                }

                // Left support (dx=0), right support (dx=6), top, bottom, and interior structures
                if (dy === totalHeight - 1 || dy === floorY || dx === 0 || dx === 6 || dy === 0) {
                    blockType = "brick"; isSolid = true;
                } else if (windowPositions.has(posKey)) {
                    blockType = "window"; color = "#87ceeb";
                } else if (posKey === windowTorchPos) {
                    blockType = "torch"; color = "#ffff00"; // Torch between windows
                } else if (torchPositions.has(posKey)) {
                    blockType = "torch"; color = "#ffff00";
                } else if (posKey === campfirePosition) {
                    blockType = "campfire"; color = "#ff8800";
                } else if (posKey === chestPosition) {
                    blockType = "chest"; isSolid = true; color = "#8b4513";
                    items = getChestLoot(gx + dx, gy + dy);
                } else if (posKey === centerFloorTrapdoor && !hasBasement) {
                    // Fill floor hole with brick if no basement
                    blockType = "brick"; isSolid = true;
                }

                blocks_storage.push({
                    id: structKey, x: (gx + dx) * block_size, y: (gy + dy) * block_size, gx: gx + dx, gy: gy + dy,
                    width: block_size, height: block_size, visible: true, opacity: 1, fading: false,
                    is_solid: isSolid, type: blockType, color: color, state: state, items: items,
                    has_backwall: blockType === "brick_backwall" || ["window"].includes(blockType), // Torch and campfire no longer have backwalls
                    houseBrickColor: brickColor, houseOriginX: gx, houseOriginY: gy
                });
                addBlockToWorld(blocks_storage[blocks_storage.length - 1]);
                deadBlocks.delete(structKey);
            }
        }

        // ADD CENTER FLOOR TRAPDOOR at (3, floorY) - ONLY IF BASEMENT EXISTS
        if (hasBasement) {
            const trapdoorKey = `${gx + 3},${gy + 6}`;
            const trapdoorBlock = {
                id: trapdoorKey,
                x: (gx + 3) * block_size,
                y: (gy + 6) * block_size,
                gx: gx + 3,
                gy: gy + 6,
                width: block_size,
                height: block_size,
                visible: true,
                opacity: 1,
                fading: false,
                is_solid: true,
                type: "trapdoor",
                color: "#6b4423",
                state: "closed",
                houseBrickColor: brickColor,
                houseOriginX: gx,
                houseOriginY: gy
            };
            addBlockToWorld(trapdoorBlock);
            activeChunks.add(trapdoorKey);
            console.log(`[HOUSE DEBUG] Trapdoor placed at ${trapdoorKey} (world: ${gx + 3},${gy + 6})`);
        }

        // ADD FLOOR TORCH at (3, floorY+1) - ONLY IF BASEMENT EXISTS
        if (hasBasement) {
            const floorTorchKey = `${gx + 3},${gy + 7}`;
            blocks_storage.push({
                id: floorTorchKey,
                x: (gx + 3) * block_size,
                y: (gy + 7) * block_size,
                gx: gx + 3,
                gy: gy + 7,
                width: block_size,
                height: block_size,
                visible: true,
                opacity: 1,
                fading: false,
                is_solid: false,
                type: "torch",
                color: "#ffff00",
                has_backwall: false,
                houseBrickColor: brickColor,
                houseOriginX: gx,
                houseOriginY: gy
            });
        addBlockToWorld(blocks_storage[blocks_storage.length - 1]);
        }

        // PLACE DOORS IN THE RIGHT SUPPORT COLUMN HOLES (2 blocks high at y=2-3)
        // Create as a single 2-block tall door object
        const doorKey = `${gx + 6},${gy + 2}`;
        const doorBlock = {
            id: doorKey,
            x: (gx + 6) * block_size,
            y: (gy + 2) * block_size,
            gx: gx + 6,
            gy: gy + 2,
            width: block_size,
            height: block_size * 2,  // 2 blocks tall
            visible: true,
            opacity: 1,
            fading: false,
            is_solid: true,
            type: "door",
            color: "#5d2906",
            state: "closed",
            houseBrickColor: brickColor,
            houseOriginX: gx,
            houseOriginY: gy,
            swingAngle: 0,
            isTallDoor: true
        };
        addBlockToWorld(doorBlock);
        deadBlocks.delete(doorKey);
        console.log(`[HOUSE DEBUG] Door placed at ${doorKey} (world: ${gx + 6},${gy + 2})`);
    }

    function generateSingleBlock(gx, gy, groundLevel) {
        const key = `${gx},${gy}`;
        const spawnGx = Math.floor(window.worldWidth / 2);
        const spawnGy = groundLevel - 1;
        const isNearSpawn = Math.abs(gx - spawnGx) <= 6 && Math.abs(gy - spawnGy) <= 4;

        const minAnomalyHeight = groundLevel - 70;

        // --- ATMOSPHERIC LAYER CHECK ---
        let anomalyNoise = getNoise(gx + 1000, gy + 1000);
        // Voids/WH: Sky only, min 70 blocks above ground, separated
        let isVoid = (gy < minAnomalyHeight) && anomalyNoise < settings.voidChance && !isNearSpawn;
        let isWhiteHole = (gy < minAnomalyHeight) && !isVoid && anomalyNoise < (settings.voidChance + settings.whiteHoleChance);

        if ((isVoid || isWhiteHole) && isNearAnomaly(gx, gy, 40)) {
            isVoid = false;
            isWhiteHole = false;
        }

        if (gy < groundLevel && !isVoid && !isWhiteHole) return; // Air space

        // --- LAYERED TERRAIN GENERATION ---
        // Dirt for first 8-12 rows, Stone everywhere below
        const dirtTransitionDepth = 8 + Math.floor(getNoise(gx * 0.1, 777) * 4);
        const isDirtLayer = gy >= groundLevel && gy < groundLevel + dirtTransitionDepth;
        const isStoneLayer = gy >= groundLevel + dirtTransitionDepth;

        if (isDirtLayer) {
            // PURE DIRT LAYER: No rewards, no stone clusters
            const block = {
                id: key, x: gx * block_size, y: gy * block_size, gx: gx, gy: gy,
                width: block_size, height: block_size, visible: true, opacity: 1, fading: false,
                is_solid: true, type: "dirt", color: "#5d3a1a"
            };
            addBlockToWorld(block);
            activeChunks.add(key);
        } else if (isStoneLayer) {
            // STONE LAYER: Includes rewards and standard stone
            let n = getNoise(gx, gy);
            let currentType = "stone";
            
            if (n < settings.diamondChance) currentType = "diamond";
            else if (n < settings.diamondChance + settings.tycoonChance) currentType = "tycoon";
            else if (n < settings.diamondChance + settings.tycoonChance + settings.orbChance) currentType = "orb";
            else if (n < settings.diamondChance + settings.tycoonChance + settings.orbChance + settings.bombChance && !isNearHouse(gx, gy, 300)) currentType = "bomb";
            
            const block = {
                id: key, x: gx * block_size, y: gy * block_size, gx: gx, gy: gy,
                width: block_size, height: block_size, visible: true, opacity: 1, fading: false,
                is_solid: ["stone", "diamond", "tycoon"].includes(currentType), 
                type: currentType, 
                color: currentType === "stone" ? "#777777" : (currentType === "diamond" ? "#00ffff" : "#ffd700")
            };
            addBlockToWorld(block);
            activeChunks.add(key);
        } else if (isVoid || isWhiteHole) {
            const block = {
                id: key, x: gx * block_size, y: gy * block_size, gx: gx, gy: gy,
                width: block_size, height: block_size, visible: true, opacity: 1, fading: false,
                is_solid: false, type: isVoid ? "void" : "whitehole", color: isVoid ? "#000000" : "#ffffff"
            };
            addBlockToWorld(block);
            activeChunks.add(key);
        }
    }

    function generateChunk(cx, cy, groundLevel) {
        const chunkKey = `${cx},${cy}`;
        if (window.loadedChunks.has(chunkKey)) return;
        window.loadedChunks.add(chunkKey);

        const startGx = cx * CHUNK_SIZE;
        const startGy = cy * CHUNK_SIZE;

        // --- PROCEDURAL BRICK STRUCTURES: SURFACE ONLY ---
        const chunkTopY = cy * CHUNK_SIZE;
        const chunkBottomY = (cy + 1) * CHUNK_SIZE;
        
        if (groundLevel >= chunkTopY && groundLevel < chunkBottomY) {
            for (let gx = startGx; gx < startGx + CHUNK_SIZE; gx++) {
                // Check probability and proximity
                if (getNoise(gx, 555) < settings.brickStructureChance && !isNearHouse(gx, groundLevel, 50)) {
                    const hasBasement = getNoise(gx, 123) > 0.5;
                    const totalHeight = hasBasement ? 10 : 7;
                    generateBrickHouse(gx, groundLevel - 7, hasBasement, totalHeight);
                    window.brickHousePositions.push({x: gx, y: groundLevel});
                }
            }
        }

        // --- PERFORMANCE: TRULY EMPTY SKY ---
        // If the entire chunk is safely above the terrain and potential anomalies, skip generation
        if ((cy + 1) * CHUNK_SIZE < groundLevel - 2) {
            return; 
        }

        for (let gx = startGx; gx < startGx + CHUNK_SIZE; gx++) {
            for (let gy = startGy; gy < startGy + CHUNK_SIZE; gy++) {
                if (gx < 0 || gx >= window.worldWidth || gy < 0 || gy >= window.worldHeight) continue;
                const key = `${gx},${gy}`;
                if (!activeChunks.has(key) && !deadBlocks.has(key)) {
                    generateSingleBlock(gx, gy, groundLevel);
                }
            }
        }
    }

    function updateWorld() {
        if (!c) return;
        
        window._lastWorldX = x_pos;
        window._lastWorldY = y_pos;

        const groundLevel = Math.floor(window.worldHeight / 2);
        const spawnGx = Math.floor(window.worldWidth / 2);
        const spawnGy = groundLevel - 1;

        // Force Unbreakable Spawn Portal at the horizontal center surface
        const spawnKey = `${spawnGx},${spawnGy}`; 
        if (!activeChunks.has(spawnKey)) {
            deadBlocks.delete(spawnKey); 
            addBlockToWorld({
                id: spawnKey, x: spawnGx * block_size, y: spawnGy * block_size, gx: spawnGx, gy: spawnGy,
                width: block_size, height: block_size, visible: true, opacity: 1, fading: false,
                is_solid: false, type: "spawn_portal", color: "#ffff00", is_placed: true
            });
            
            // Add Unbreakable Foundation below
            const foundationKey = `${spawnGx},${spawnGy + 1}`;
            deadBlocks.delete(foundationKey);
            addBlockToWorld({
                id: foundationKey, x: spawnGx * block_size, y: (spawnGy + 1) * block_size, gx: spawnGx, gy: spawnGy + 1,
                width: block_size, height: block_size, visible: true, opacity: 1, fading: false,
                is_solid: true, type: "spawn_foundation", color: "#2a2a2a", is_placed: true
            });
        }

        // --- NEW: CHUNK LOADING LOGIC ---
        // Increased padding to ensure terrain is loaded before it enters the FOV
        const startCx = Math.floor(cameraX / (block_size * CHUNK_SIZE)) - 2;
        const endCx = Math.floor((cameraX + c.width) / (block_size * CHUNK_SIZE)) + 2;
        const startCy = Math.floor(cameraY / (block_size * CHUNK_SIZE)) - 2;
        const endCy = Math.floor((cameraY + c.height) / (block_size * CHUNK_SIZE)) + 2;

        for (let cx = startCx; cx <= endCx; cx++) {
            for (let cy = startCy; cy <= endCy; cy++) {
                const chunkKey = `${cx},${cy}`;
                if (!window.loadedChunks.has(chunkKey)) {
                    generateChunk(cx, cy, groundLevel);
                    window.loadedChunks.add(chunkKey);
                }
            }
        }

        // Memory Management: Aggressive culling of distant chunks and blocks
        // --- PERFORMANCE: Authoritative Chunk Management ---
        // Always use target coordinates (physics) for chunk logic to prevent race conditions during high-velocity movement
        const playerGx = Math.floor(targetX / block_size) || 0;
        const playerGy = Math.floor(targetY / block_size) || 0;
        const playerCx = Math.floor(playerGx / CHUNK_SIZE);
        const playerCy = Math.floor(playerGy / CHUNK_SIZE);

        window.purgeCounter = (window.purgeCounter || 0) + 1;
        if (window.purgeCounter % 16 === 0) { // Throttled for optimal performance
            const chunkPurgeDist = 5; // Keep a 11x11 area of chunks around player

            // 1. Cull Procedural Chunks
            for (const [chunkKey, chunk] of window.worldChunks) {
                const [cx, cy] = chunkKey.split(',').map(Number);
                if (Math.abs(cx - playerCx) > chunkPurgeDist || Math.abs(cy - playerCy) > chunkPurgeDist) {
                    const hasPermanent = chunk.some(b => b.is_placed || b.type === 'rip' || b.type === 'spawn_portal');
                    if (!hasPermanent) {
                        chunk.forEach(b => activeChunks.delete(b.id));
                        window.worldChunks.delete(chunkKey);
                        window.loadedChunks.delete(chunkKey);
                    } else {
                        // Filter only procedural blocks out of the chunk
                        const preserved = chunk.filter(b => b.is_placed || b.type === 'rip' || b.type === 'spawn_portal');
                        chunk.forEach(b => { if(!b.is_placed && b.type !== 'rip' && b.type !== 'spawn_portal') activeChunks.delete(b.id); });
                        window.worldChunks.set(chunkKey, preserved);
                    }
                }
            }
            
            // Synchronize array with cleaned Map to ensure tooltips and physics are accurate
            blocks_storage = [];
            for (let chunk of window.worldChunks.values()) {
                blocks_storage.push(...chunk);
            }
            
            // Ensure anomalies are never culled if they are close, and prioritize them in the storage
            blocks_storage.sort((a, b) => (["void", "whitehole"].includes(b.type) ? 1 : -1));
            
            // Synchronize anomaly tracking array with actual blocks in memory to fix "ghost" detection warnings
            window.anomalyPositions = getBlocksNear(x_pos, y_pos, 25)
                .filter(b => ["void", "whitehole"].includes(b.type))
                .map(b => ({gx: b.gx, gy: b.gy, type: b.type}));
            
            // Prevent deadBlocks Set from causing memory issues over time
            // Prevent deadBlocks Set from causing memory issues over time
            if (deadBlocks.size > 5000) {
                const keysToRemove = [];
                for (let id of deadBlocks) {
                    const parts = id.split(',');
                    if (parts.length === 2) {
                        const bx = parseInt(parts[0]);
                        const by = parseInt(parts[1]);
                        if (Math.abs(bx - playerGx) > 40 || Math.abs(by - playerGy) > 40) keysToRemove.push(id);
                    }
                }
                keysToRemove.forEach(k => deadBlocks.delete(k));
            }
        }
    }

    // Pre-calculate stars for the night sky background
    const stars = Array.from({ length: 150 }, () => ({
        x: Math.random(),
        y: Math.random(),
        size: Math.random() * 1.5,
        twinkle: Math.random() * Math.PI * 2
    }));

    // Initialize layered parallax clouds with refined depth layers
    const clouds = Array.from({ length: 3 }, () => {
        const layer = Math.random(); // 0: furthest, 1: closest
        const segments = 5 + Math.floor(Math.random() * 5);
        // Pre-generate segment data for performance
        const segmentData = Array.from({ length: segments }, (_, i) => ({
            offX: (Math.random() - 0.5) * 200,
            offY: (Math.random() - 0.5) * 80,
            sw: 50 + Math.random() * 120,
            sh: 35 + Math.random() * 60,
            depth: Math.random() * 16, // Individual segment volumetric height
            turbulence: Math.random() * 0.8,
            colorVar: (Math.random() - 0.5) * 0.15 // Subtle color variation per segment
        }));

        return {
            x: Math.random() * 4000,
            y: Math.random() * 1000,
            width: 350,
            height: 180,
            layer: layer,
            speed: 0.08 + layer * 0.25, // Smoother speed progression
            opacity: 0.15 + layer * 0.7, // Better opacity curve
            parallax: 0.03 + layer * 0.18, // Refined depth parallax
            seed: Math.random() * 100,
            windOffset: Math.random() * 2,
            segments: segmentData,
            color: layer > 0.7 ? "#ffffff" : layer > 0.4 ? "#eef5ff" : "#ddeeff",
            shadow: layer > 0.7 ? "#d0d0d0" : "#bcc6d6",
            highlight: layer > 0.7 ? "#ffffff" : "#f5fafe"
        };
    }).sort((a, b) => a.layer - b.layer);

    function drawBackground() {
        const cycleLength = 600000; 
        const time = Date.now() % cycleLength;
        const progress = time / cycleLength;
        
        // --- REFINED ATMOSPHERIC BACKGROUND ---
        // Deep space nebula / Haze layer responsive to day/night cycle
        const hazeIntensity = (progress > 0.8 || progress < 0.2) ? 0.4 : 0.1;
        
        ctx.save();
        ctx.globalCompositeOperation = 'screen';
        const hazeGrad = ctx.createRadialGradient(c.width/2, c.height/2, 0, c.width/2, c.height/2, c.width);
        hazeGrad.addColorStop(0, `rgba(80, 0, 120, ${hazeIntensity * 0.3})`);
        hazeGrad.addColorStop(0.5, `rgba(40, 0, 80, ${hazeIntensity * 0.1})`);
        hazeGrad.addColorStop(1, "transparent");
        ctx.fillStyle = hazeGrad;
        ctx.fillRect(0, 0, c.width, c.height);
        ctx.restore();

        // --- MASSIVE BACKGROUND REFINEMENT: DEEP SPACE NEBULA ---
        ctx.save();
        ctx.globalCompositeOperation = 'screen';
        const nebulaTime = Date.now() * 0.0002;
        for (let i = 0; i < 3; i++) {
            const nx = (Math.sin(nebulaTime + i) * 100 + c.width/2);
            const ny = (Math.cos(nebulaTime * 0.8 + i) * 100 + c.height/2);
            const nGrad = ctx.createRadialGradient(nx, ny, 0, nx, ny, 300);
            const alpha = 0.05 + Math.sin(nebulaTime + i) * 0.02;
            nGrad.addColorStop(0, i === 0 ? `rgba(0, 255, 255, ${alpha})` : i === 1 ? `rgba(255, 0, 255, ${alpha})` : `rgba(100, 100, 255, ${alpha})`);
            nGrad.addColorStop(1, "transparent");
            ctx.fillStyle = nGrad; ctx.fillRect(0, 0, c.width, c.height);
        }
        ctx.restore();

        let zenithColor, horizonColor, starsOpacity = 0;

        if (window.weatherState.type !== 'clear') {
            zenithColor = "#222222";
            horizonColor = "#444444";
            starsOpacity = 0;
        } else {

        // Detailed sky color interpolation for different times of day
        if (progress < 0.15) { // Midnight to Pre-Dawn
            const p = progress / 0.15;
            zenithColor = lerpColor("#000005", "#1a1a2e", p);
            horizonColor = lerpColor("#00001a", "#ff5e00", p);
            starsOpacity = 1 - p;
        } else if (progress < 0.25) { // Dawn to Full Day
            const p = (progress - 0.15) / 0.1;
            zenithColor = lerpColor("#1a1a2e", "#1e90ff", p);
            horizonColor = lerpColor("#ff5e00", "#87ceeb", p);
        } else if (progress < 0.65) { // High Noon / Full Day
            zenithColor = "#1e90ff";
            horizonColor = "#87ceeb";
        } else if (progress < 0.8) { // Day to Sunset
            const p = (progress - 0.65) / 0.15;
            zenithColor = lerpColor("#1e90ff", "#1a1a2e", p);
            horizonColor = lerpColor("#87ceeb", "#ff5e00", p);
        } else if (progress < 0.9) { // Sunset to Night
            const p = (progress - 0.8) / 0.1;
            zenithColor = lerpColor("#1a1a2e", "#000005", p);
            horizonColor = lerpColor("#ff5e00", "#00001a", p);
            starsOpacity = p;
        } else { // Dead of Night
            zenithColor = "#000005";
            horizonColor = "#00001a";
            starsOpacity = 1;
        }
        }

        // Render Vertical Linear Sky Gradient
        const skyGrad = ctx.createLinearGradient(0, 0, 0, c.height);
        skyGrad.addColorStop(0, zenithColor);
        skyGrad.addColorStop(1, horizonColor);
        ctx.fillStyle = skyGrad;
        ctx.fillRect(0, 0, c.width, c.height);

        // Render stars with pseudo-random twinkle
        if (starsOpacity > 0) {
            ctx.save();
            ctx.globalAlpha = starsOpacity;
            stars.forEach((s, i) => {
                const t = Math.sin(Date.now() / 1000 + s.twinkle) * 0.5 + 0.5;
                ctx.fillStyle = `rgba(255, 255, 255, ${t})`;
                ctx.beginPath();
                // Add parallax drift to stars for perceived depth during traversal
                const px = (s.x * c.width - cameraX * 0.015 + c.width) % c.width;
                const py = (s.y * c.height * 0.8 - cameraY * 0.015 + c.height) % c.height;
                ctx.arc(px, py, s.size, 0, Math.PI * 2);
                ctx.fill();
            });
            ctx.restore();
        }

        // --- PIXELATED LAYERED PARALLAX CLOUDS WITH REFINED DEPTH ---
        ctx.save();
        const cloudTime = Date.now() * 0.005;
        const globalWindDrift = Math.sin(Date.now() * 0.0001) * 0.3; // Subtle global wind variation
        
        clouds.forEach(cloud => {
            // Define wrap-around range for infinite scrolling clouds
            const rangeX = c.width + cloud.width + 600;
            const rangeY = c.height + 400;
            
            // Enhanced parallax calculation with wind influence
            const windInfluence = globalWindDrift * (1 - cloud.layer);
            let cx = ((cloud.x - (cameraX * cloud.parallax) + (cloudTime * cloud.speed) + windInfluence) % rangeX + rangeX) % rangeX - 300;
            let cy = ((cloud.y - (cameraY * cloud.parallax * 0.6)) % rangeY + rangeY) % rangeY - 100;
            
            // Depth-based opacity with smoother falloff
            const depthOpacity = cloud.opacity * (window.weatherState.type === 'clear' ? 1 : 0.4);
            
            cloud.segments.forEach((seg, segIdx) => {
                // Multi-frequency billow for organic movement
                const billow1 = Math.sin(cloudTime * 0.15 + cloud.seed + segIdx) * 8;
                const billow2 = Math.sin(cloudTime * 0.08 + cloud.seed * 0.5 + segIdx * 0.3) * 4;
                const billow = billow1 + billow2;
                
                // Turbulent offset per segment
                const turbulentX = Math.sin(cloudTime * 0.12 + seg.turbulence) * seg.turbulence * 6;
                
                const rx = Math.round((cx + seg.offX + turbulentX) / 4) * 4;
                const ry = Math.round((cy + seg.offY + billow) / 4) * 4;
                const rw = Math.round(seg.sw / 4) * 4;
                const rh = Math.round(seg.sh / 4) * 4;

                // 3D Depth Logic: Enhanced stacked layers for volumetric effect
                const depthSteps = 3 + Math.ceil(seg.depth / 8);
                for (let d = depthSteps; d >= 0; d--) {
                    const depthOff = d * 3; // Finer depth steps
                    const isShadow = d > Math.ceil(depthSteps * 0.6);
                    const isHighlight = d === 0;
                    const isMidtone = !isShadow && !isHighlight;

                    const dx = rx;
                    const dy = ry + depthOff;
                    
                    // Depth-based opacity for smooth layering
                    const depthAlpha = depthOpacity * (1 - (d / (depthSteps + 1)) * 0.4);
                    ctx.globalAlpha = depthAlpha;

                    if (isShadow) {
                        // Darker shadow layer
                        ctx.fillStyle = cloud.shadow;
                        ctx.fillRect(dx, dy, rw, rh);
                    } else if (isHighlight) {
                        // Subtle top rim highlight with color variation
                        ctx.globalAlpha = depthAlpha * 0.7;
                        ctx.fillStyle = cloud.highlight;
                        ctx.fillRect(dx, dy - 3, rw, 3);
                        
                        // Main segment with color variation
                        ctx.globalAlpha = depthAlpha;
                        const hueShift = seg.colorVar;
                        ctx.fillStyle = cloud.color;
                        ctx.fillRect(dx, dy, rw, rh);
                    } else {
                        // Midtone layers
                        ctx.fillStyle = cloud.color;
                        ctx.fillRect(dx, dy, rw, rh);
                    }
                }
            });
        });
        ctx.restore();

        const angle = (progress * Math.PI * 2) - (Math.PI / 2);
        const orbitRadius = Math.max(c.width, c.height) * 0.95;
        const centerX = c.width / 2;
        const centerY = c.height + 200;

        // Calculate celestial positions
        const sunX = centerX + Math.cos(angle) * orbitRadius;
        const sunY = centerY + Math.sin(angle) * orbitRadius;
        const moonX = centerX + Math.cos(angle + Math.PI) * orbitRadius;
        const moonY = centerY + Math.sin(angle + Math.PI) * orbitRadius;

        // Sun, Glow, and Scattering Bloom
        if (sunY < c.height + 300) {
            const sunIntensity = Math.max(0, 1 - (sunY / c.height));
            
            // Large atmospheric bloom glare
            const bloom = ctx.createRadialGradient(sunX, sunY, 50, sunX, sunY, 450);
            bloom.addColorStop(0, `rgba(255, 220, 100, ${0.25 * sunIntensity})`);
            bloom.addColorStop(1, "rgba(255, 100, 0, 0)");
            ctx.fillStyle = bloom;
            ctx.fillRect(0, 0, c.width, c.height);

            // Solar core rendering
            const sunGrad = ctx.createRadialGradient(sunX, sunY, 0, sunX, sunY, 70);
            sunGrad.addColorStop(0, "#fffbd0");
            sunGrad.addColorStop(0.5, "#ffff88");
            sunGrad.addColorStop(1, "rgba(255, 255, 0, 0)");
            ctx.fillStyle = sunGrad;
            ctx.beginPath(); ctx.arc(sunX, sunY, 80, 0, Math.PI * 2); ctx.fill();
        }

        // Moon & Lunar Reflection
        if (moonY < c.height + 300) {
            const moonGrad = ctx.createRadialGradient(moonX, moonY, 0, moonX, moonY, 35);
            moonGrad.addColorStop(0, "#ffffff");
            moonGrad.addColorStop(1, "rgba(220, 220, 255, 0)");
            ctx.fillStyle = moonGrad;
            ctx.beginPath(); ctx.arc(moonX, moonY, 40, 0, Math.PI * 2); ctx.fill();
        }
    }

    function drawWeather() {
        if (window.weatherState.type === 'clear') return;
        
        ctx.save();
        const time = Date.now();
        const isStorm = window.weatherState.type === 'storm';
        const particleCount = isStorm ? 150 : 80;
        
        ctx.strokeStyle = isStorm ? "rgba(200, 200, 255, 0.6)" : "rgba(150, 150, 255, 0.4)";
        ctx.lineWidth = 1;
        
        for (let i = 0; i < particleCount; i++) {
            const x = (Math.sin(i * 123.45 + time * 0.001) * 0.5 + 0.5) * c.width;
            const speed = 10 + (i % 5) * 2;
            const y = ((time * speed * 0.05 + i * 100) % (c.height + 100)) - 50;
            
            ctx.beginPath();
            ctx.moveTo(x, y);
            ctx.lineTo(x - 2, y + 10);
            ctx.stroke();
        }
        
        if (isStorm && Math.random() < 0.01) {
            ctx.fillStyle = "rgba(255, 255, 255, 0.3)";
            ctx.fillRect(0, 0, c.width, c.height);
        }
        ctx.restore();
    }

    // --- 9. INTERACTION & REWARDS ---
    // Update all resource displays (inventory panel, shop displays, etc.)
    function updateAllResourceDisplays() {
        if (uiUpdateScheduled) return;
        uiUpdateScheduled = true;
        requestAnimationFrame(() => {
            uiUpdateScheduled = false;
        // Update inventory UI
        updateInventoryUI(); 
        
        // Update shop resource displays
        const orbsDisplay = document.getElementById('shop-orbs-display');
        if (orbsDisplay) {
            orbsDisplay.textContent = window.orbs_balance || 0;
        }
        
        const diamondsDisplay = document.getElementById('shop-diamonds-display');
        if (diamondsDisplay) {
            diamondsDisplay.textContent = window.user_diamond_balance || 0;
        }
        
        // Update build slot badges
        for (const [item, count] of Object.entries(window.inventory)) {
            const slot = document.querySelector(`.build-slot[data-type="${item}"]`);
            if (slot) {
                let badge = slot.querySelector('.inv-badge');
                if (!badge) {
                    badge = document.createElement('div');
                    badge.className = 'inv-badge';
                    badge.style.cssText = "position:absolute; top:-5px; right:-5px; background:#00ffff; color:#000; font-size:10px; font-weight:bold; padding:2px 6px; border-radius:10px; border:1px solid #000; box-shadow: 0 2px 5px rgba(0,0,0,0.5);";
                    slot.style.position = 'relative';
                    slot.appendChild(badge);
                }
                badge.textContent = count;
                slot.style.opacity = count > 0 ? '1' : '0.4';
                slot.style.cursor = count > 0 ? 'pointer' : 'not-allowed';
            }
        }
        });
    }
    
    function updateInventoryUI() {
        if (invUpdateScheduled) return;
        invUpdateScheduled = true;
        requestAnimationFrame(() => {
            invUpdateScheduled = false;
        const invSlots = document.getElementById('inventory-slots');
        if (!invSlots) return;
        invSlots.innerHTML = '';
        
        for (const [item, count] of Object.entries(window.inventory)) {
            if (count <= 0) continue;
            const itemDiv = document.createElement('div');
            itemDiv.style.cssText = "width:55px; height:55px; background:rgba(0,255,255,0.1); border:1px solid #00ffff; border-radius:6px; display:flex; align-items:center; justify-content:center; cursor:pointer; font-size:10px; flex-direction:column; text-align:center; transition:0.2s; position:relative;";
            
            const iconMap = {
                torch: '🔦', campfire: '🔥', cash: '🌈', solid: '✖', 
                stone: '🪨', brick: '🧱', portal: '🌀', void: '🕳️', whitehole: '⚪',
                wood: '🪵', leaf: '🍃', chair: '🪑', table: '🗄️',
                plank: '📏',
                window: '🪟', door: '🚪'
            };
            const icon = iconMap[item] || '📦';
            
            const labelMap = {
                cash: 'NORMAL', solid: 'WALL', whitehole: 'WHITE HOLE'
            };
            const label = labelMap[item] || item.toUpperCase();

            itemDiv.innerHTML = `<span style="font-size:22px;">${icon}</span><span style="color:#00ffff; font-weight:bold; font-size:9px; margin-top:2px;">${count}x</span>`;
            itemDiv.onclick = () => showTransferDialog({ type: item }, 'inventory', 'chest');
            invSlots.appendChild(itemDiv);
        }
        });
    }

    function showItemRemovalPanel(block, x, y) {
        const existing = document.getElementById('item-removal-panel');
        if (existing) existing.remove();

        // --- PORTAL PROTECTION PROTOCOL ---
        if (["portal", "spawn_portal"].includes(block.type)) {
            const panel = document.createElement('div');
            panel.id = 'item-removal-panel';
            panel.style.cssText = `position:fixed; top:${y}px; left:${x}px; background:rgba(20,20,20,0.95); border:2px solid #ff00ff; padding:15px; border-radius:8px; z-index:30000000; box-shadow:0 10px 30px rgba(0,0,0,0.8); font-family:monospace; text-align:center; backdrop-filter:blur(5px);`;
            panel.innerHTML = `
                <div style="color:#ff00ff; font-size:10px; margin-bottom:10px; font-weight:bold; text-transform:uppercase; letter-spacing:1px;">QUANTUM ANOMALY DETECTED</div>
                <div style="color:#aaa; font-size:9px; margin-bottom:15px; line-height:1.4;">STRUCTURAL INTEGRITY CRITICAL.<br>BRIDGE DECONSTRUCTION BLOCKED.</div>
                <button id="close-removal-panel" style="width:100%; background:#444; color:#ccc; border:none; padding:8px; border-radius:4px; cursor:pointer; font-size:10px; font-weight:bold;">CLOSE</button>
            `;
            document.body.appendChild(panel);
            document.getElementById('close-removal-panel').onclick = () => panel.remove();
            return;
        }

        const panel = document.createElement('div');
        panel.id = 'item-removal-panel';
        panel.style.cssText = `position:fixed; top:${y}px; left:${x}px; background:rgba(20,20,20,0.95); border:1px solid #ffcc00; padding:12px; border-radius:8px; z-index:30000000; box-shadow:0 10px 30px rgba(0,0,0,0.8); font-family:monospace; text-align:center; backdrop-filter:blur(5px);`;
        
        // Check if this is a protected block
        const protectedBlockTypes = ["solid", "bomb", "void", "whitehole", "brick", "brick_wall", "brick_backwall"];
        const isProtected = protectedBlockTypes.includes(block.type);
        
        const buttonLabel = isProtected ? "🔨 HAMMER BREAK" : "REMOVE ITEM";
        const borderColor = isProtected ? "#00ff00" : "#ffcc00";
        
        panel.style.borderColor = borderColor;
        panel.innerHTML = `
            <div style="color:${borderColor}; font-size:10px; margin-bottom:10px; font-weight:bold; text-transform:uppercase; letter-spacing:1px;">${block.type.toUpperCase()} DETECTED</div>
            <button id="remove-item-btn" style="width:100%; background:linear-gradient(#ff4444, #880000); color:white; border:1px solid #fff; padding:8px 15px; border-radius:4px; cursor:pointer; font-weight:bold; font-size:11px; margin-bottom:5px;">${buttonLabel}</button>
            <button id="cancel-remove-btn" style="width:100%; background:#444; color:#ccc; border:none; padding:5px; border-radius:4px; cursor:pointer; font-size:10px;">CANCEL</button>
        `;
        document.body.appendChild(panel);

        document.getElementById('remove-item-btn').onclick = () => {
            // Unified removal call cleanses all data structures
            removeBlockFromWorld(block.id);
            claimReward(block);
            panel.remove();
            playEchoPopSound();
        };

        document.getElementById('cancel-remove-btn').onclick = () => {
            panel.remove();
        };
    }

    // Close removal panel if clicking elsewhere
    document.addEventListener('mousedown', (e) => {
        const panel = document.getElementById('item-removal-panel');
        if (panel && !panel.contains(e.target)) panel.remove();
    });

    function claimReward(block) {
        if (["spawn_portal", "rip", "spawn_foundation"].includes(block.type)) return; 

        // Ensure Map, Array, and Active sets are all cleaned up
        removeBlockFromWorld(block.id);
        
        if (socket && socket.connected) socket.emit("blockDestroyed", block.id);

        if (block.type === "wood" || block.type === "plank" || block.type === "brick") {
            const now = Date.now();
            if (block.lastHitTime && now - block.lastHitTime < 400) return; // Prevent instant breaking
            block.hits = (block.hits || 0) + 1;
            block.lastHitTime = now;
            if (block.hits < 2) {
                playPopSound(); // Audio feedback for hit
                return; 
            }
        }

        const rewardX = block.x + Math.round(block_size * 0.15);
        const rewardY = block.y + Math.round(block_size * 0.5);

        // Handle placement blocks recovery
        const recoveryMap = {
            "stone": "stone", "wood": "wood", "leaf": "leaf", "solid": "solid", 
            "brick": "brick", "brick_wall": "brick", "window": "window", "door": "door", 
            "trapdoor": "trapdoor", "chest": "chest", "ladder": "ladder", "stick": "stick", 
            "torch": "torch", "campfire": "campfire", "plank": "plank", "chair": "chair", 
            "table": "table", "portal": "portal", "void": "void", "whitehole": "whitehole"
        };

        if (block.type === "diamond") {
            if (typeof user_diamond_balance !== 'undefined') user_diamond_balance += 1;
            playDiamondSound();
            rewards_storage.push({ x: rewardX, y: rewardY, amount: "💎", opacity: 1, scale: 2.8 });
        } else if (block.type === "tycoon") {
            if (typeof user_tycoon_score !== 'undefined') user_tycoon_score += 3;
            playTycoonSound();
            rewards_storage.push({ x: rewardX, y: rewardY, amount: "+3 PTS", opacity: 1, scale: 1.8 });
        } else if (block.type === "orb") {
            let orbAmount = settings.orbReward;
            if (typeof window.orbs_balance !== 'undefined') window.orbs_balance += orbAmount;
            document.getElementById('shop-orbs-display').textContent = window.orbs_balance || 0;
            playOrbSound();
            rewards_storage.push({ x: rewardX, y: rewardY, amount: `+${orbAmount} ORBS`, opacity: 1, scale: 1.8 });
        } else if (block.type === "heal") {
            window.playerHealth = Math.min(settings.maxHealth, (window.playerHealth || 5) + 1);
            playHealSound();
            rewards_storage.push({ x: rewardX, y: rewardY, amount: "❤️+1", opacity: 1, scale: 2.0 });
        } else if (recoveryMap[block.type]) {
            window.inventory[recoveryMap[block.type]] = (window.inventory[recoveryMap[block.type]] || 0) + 1;
            updateInventoryUI();
        } else if (block.type === "bomb") {
            rewards_storage.push({ x: rewardX, y: rewardY, amount: "BOOM", opacity: 1, scale: 1.6 });
        } else {
            let winAmount = settings.isCashGrab ? (Math.floor(Math.random() * 5) + 1) : (settings.manualCash > 0 ? settings.manualCash : 5);
            if (typeof user_fund_balance !== 'undefined') user_fund_balance += parseFloat(winAmount);
            rewards_storage.push({ x: rewardX, y: rewardY, amount: `+$${parseFloat(winAmount).toFixed(2)}`, opacity: 1, scale: 1.6 });
            
            // Collect Normal Terrain
            window.inventory.cash++;
            updateInventoryUI();
        }
        if (block.type !== "diamond" && block.type !== "tycoon") playPopSound();
    }

    function gameOver(killerName = "Environment") {
        if (gameOverTriggered) return; // Prevent repeated game over calls
        gameOverTriggered = true;
        respawnAfterBomb = true; // Set flag for bomb respawn
        gameActive = false;
        playBombSound();
        
        // Place RIP block at death location
        const ripBlockId = `rip-${Date.now()}`;
        const ripBlock = {
            id: ripBlockId,
            x: x_pos,
            y: y_pos,
            gx: Math.floor(x_pos / block_size),
            gy: Math.floor(y_pos / block_size),
            width: block_size,
            height: block_size,
            visible: true,
            opacity: 1,
            fading: false,
            is_solid: false,
            type: 'rip',
            color: '#808080',
            playerName: window.playerUsername || "Unknown"
        };
        blocks_storage.push(ripBlock);
        activeChunks.add(ripBlockId);
        
        // Broadcast RIP block to all players in the universe
        if (socket && socket.connected) {
            socket.emit("placeBlock", ripBlock);
        }

        let fadeOut = setInterval(() => {
            playerOpacity -= 0.05;
            if (playerOpacity <= 0) { 
                clearInterval(fadeOut); 
                showDeathDialog(killerName);
            }
        }, 50);
    }

    // --- 9. DEATH DIALOG ---
    function showDeathDialog(killerName) {
        // Prevent multiple death dialogs
        if (document.getElementById('death-dialog')) return;
        
        // Create overlay to block interaction
        const overlay = document.createElement('div');
        overlay.id = 'death-overlay';
        overlay.style.cssText = `position:fixed; top:0; left:0; width:100%; height:100%; background:rgba(0,0,0,0.8); z-index:9999;`;
        document.body.appendChild(overlay);
        
        const dialog = document.createElement('div');
        dialog.id = 'death-dialog';
        dialog.style.cssText = `position:fixed; top:50%; left:50%; transform:translate(-50%,-50%); background:linear-gradient(145deg, #2a0000, #000); color:white; padding:40px; border-radius:15px; border:3px solid #ff0000; z-index:10000; text-align:center; font-family:sans-serif; width:400px; box-shadow:0 0 50px rgba(255,0,0,0.5);`;
        dialog.innerHTML = `
            <h1 style="color:#ff4444; font-size:32px; margin:0 0 20px 0; text-transform:uppercase;">💀 YOU DIED 💀</h1>
            <p style="font-size:18px; color:#ffcc00; margin:20px 0;">Killed by: <span style="color:#ff6666; font-weight:bold;">${killerName}</span></p>
            <button id="respawn-btn" style="padding:15px 30px; background:#ff0000; color:white; border:none; border-radius:8px; font-weight:bold; font-size:16px; cursor:pointer; margin-top:20px;">RESPAWN NOW</button>
        `;
        document.body.appendChild(dialog);
        
        // Manual respawn only via button
        const respawnBtn = document.getElementById('respawn-btn');
        
        if (respawnBtn) {
            respawnBtn.onclick = () => {
                respawnPlayer();
            };
        }
    }

    function respawnPlayer() {
        const respawnBtn = document.getElementById('respawn-btn');
        if (!respawnBtn) return;
        
        // Disable button and start countdown
        respawnBtn.disabled = true;
        respawnBtn.textContent = "RESPAWNING IN 3...";
        
        let countdown = 3;
        const countdownInterval = setInterval(() => {
            countdown--;
            if (countdown > 0) {
                respawnBtn.textContent = `RESPAWNING IN ${countdown}...`;
            } else {
                clearInterval(countdownInterval);
                // Perform respawn
                performRespawn();
            }
        }, 1000);
    }

    function performRespawn() {
        // Reset player state
        window.playerHealth = settings.maxHealth;
        window.playerDied = false;
        window.heartFlashTime = 0; // Clear any flashing effects
        gameActive = true;
        gameOverTriggered = false;
        
        // Respawn at anchored point
        x_pos = window.respawnPoint.x;
        y_pos = window.respawnPoint.y;
        targetX = window.respawnPoint.x;
        targetY = window.respawnPoint.y;
        
        // Remove death dialog and overlay
        const dialog = document.getElementById('death-dialog');
        const overlay = document.getElementById('death-overlay');
        if (dialog) dialog.remove();
        if (overlay) overlay.remove();
        
        // Restart the game loop
        if (!window.currentGeminiGameLoop) {
            animate();
        }
        
        // Notify server of respawn
        if (socket && socket.connected) {
            socket.emit("playerRespawn", { health: 5 });
            socket.emit("move", { x: targetX, y: targetY });
        }
    }

    function showTeleportPanel() {
        // Prevent multiple teleport panels
        if (document.getElementById('teleport-dialog')) return;
        
        // Create overlay to block interaction
        const overlay = document.createElement('div');
        overlay.id = 'teleport-overlay';
        overlay.style.cssText = `position:fixed; top:0; left:0; width:100%; height:100%; background:rgba(0,0,0,0.8); z-index:9999;`;
        document.body.appendChild(overlay);
        
        const dialog = document.createElement('div');
        dialog.id = 'teleport-dialog';
        dialog.style.cssText = `position:fixed; top:50%; left:50%; transform:translate(-50%,-50%); background:linear-gradient(145deg, #2a002a, #000); color:white; padding:40px; border-radius:15px; border:3px solid #800080; z-index:10000; text-align:center; font-family:sans-serif; width:400px; box-shadow:0 0 50px rgba(128,0,128,0.5);`;
        dialog.innerHTML = `
            <h1 style="color:#ff00ff; font-size:32px; margin:0 0 20px 0; text-transform:uppercase;">🌀 TELEPORT 🌀</h1>
                <button id="warp-to-spawn-btn" style="width:100%; padding:15px; background:linear-gradient(#886600, #443300); color:#ffcc00; border:2px solid #ffcc00; border-radius:8px; font-weight:bold; cursor:pointer; margin-bottom:10px; display:flex; align-items:center; justify-content:center; text-transform:uppercase;">
                    <div style="width:16px; height:16px; background:radial-gradient(circle, #fff 0%, #ff0 30%, #a80 60%, #000 100%); border:1px solid #ff0; margin-right:12px; border-radius:2px; box-shadow: 0 0 10px #ff0;"></div>
                    WARP TO SPAWN
                </button>
            <p style="font-size:18px; color:#ffcc00; margin:20px 0;">Enter coordinates to teleport:</p>
            <div style="margin:20px 0;">
                <label style="color:#aaa;">X: </label>
                <input type="number" id="teleport-x" value="${Math.round(x_pos)}" style="width:80px; background:#000; color:#0f0; border:1px solid #333; border-radius:3px; padding:5px;">
                <label style="color:#aaa; margin-left:20px;">Y: </label>
                <input type="number" id="teleport-y" value="${Math.round(y_pos)}" style="width:80px; background:#000; color:#0f0; border:1px solid #333; border-radius:3px; padding:5px;">
            </div>
            <div id="player-warp-container" style="margin-bottom:20px; background:rgba(0,0,0,0.3); border:1px solid #444; border-radius:8px; padding:10px; text-align:left;">
                <p style="font-size:12px; color:#aaa; margin:0 0 8px 0; font-weight:bold; text-transform:uppercase;">Warp to Active Player:</p>
                <div id="player-warp-list" style="max-height:100px; overflow-y:auto; display:flex; flex-direction:column; gap:5px;"></div>
            </div>
            <button id="teleport-btn" style="width:100%; padding:15px; background:#800080; color:white; border:none; border-radius:8px; font-weight:bold; cursor:pointer; margin-bottom:10px;">WARP TO COORDS</button>
            <button id="teleport-random" style="width:100%; padding:15px; background:#444; color:white; border:none; border-radius:8px; font-weight:bold; cursor:pointer; margin-bottom:10px;">🌀 RANDOM JUMP</button>
            <button id="set-respawn-btn" style="width:100%; padding:15px; background:#00aa00; color:white; border:none; border-radius:8px; font-weight:bold; cursor:pointer; margin-bottom:10px;">⚓ SET AS RESPAWN</button>
            <button id="teleport-cancel" style="padding:15px 30px; background:#666; color:white; border:none; border-radius:8px; font-weight:bold; font-size:16px; cursor:pointer; margin:10px;">CANCEL</button>
        `;
        document.body.appendChild(dialog);

        document.getElementById('warp-to-spawn-btn').onclick = () => {
            const sx = 17.5 * block_size;
            const sy = 17.5 * block_size;
            x_pos = targetX = sx;
            y_pos = targetY = sy;
            dialog.remove(); overlay.remove();
            if (socket && socket.connected) socket.emit("move", { x: targetX, y: targetY });
            triggerWarpEffect();
            rewards_storage.push({ x: sx, y: sy, amount: "WARP TO SPAWN", opacity: 1, scale: 1.5 });
        };

        // Logic to populate player warp list
        const warpList = document.getElementById('player-warp-list');
        let hasPlayers = false;
        Object.values(remotePlayers).forEach(p => {
            if (!p.id || p.id === socket.id) return;
            hasPlayers = true;
            const name = p.name || `Guest_${p.id.substring(0,4)}`;
            const pBtn = document.createElement('button');
            pBtn.textContent = `WARP TO ${name.toUpperCase()}`;
            pBtn.style.cssText = `background:#111; color:#0f0; border:1px solid #0f0; padding:10px; cursor:pointer; font-family:monospace; font-size:11px; border-radius:5px; text-align:center; transition:0.2s; font-weight:bold;`;
            pBtn.onmouseover = () => { pBtn.style.background = "#00ff00"; pBtn.style.color = "#000"; };
            pBtn.onmouseout = () => { pBtn.style.background = "#111"; pBtn.style.color = "#0f0"; };
            pBtn.onclick = () => {
                // Offset teleport to prevent spawning inside player
                const newX = p.x + block_size;
                const newY = p.y;
                
                if (settings.movementMode === 'grid') {
                    x_pos = targetX = Math.floor(newX / block_size) * block_size + block_size / 2;
                    y_pos = targetY = Math.floor(newY / block_size) * block_size + block_size / 2;
                } else {
                    x_pos = targetX = newX;
                    y_pos = targetY = newY;
                }
                
                dialog.remove(); overlay.remove();
                if (socket && socket.connected) socket.emit("move", { x: targetX, y: targetY });
                triggerWarpEffect();
                rewards_storage.push({ x: newX, y: newY, amount: `WARPED TO ${name}`, opacity: 1, scale: 1.5 });
            };
            warpList.appendChild(pBtn);
        });
        if (!hasPlayers) warpList.innerHTML = `<p style="color:#555; font-size:10px; margin:0; text-align:center;">NO REMOTE SIGNALS DETECTED...</p>`;
        
        document.getElementById('teleport-btn').onclick = () => {
            const newX = parseFloat(document.getElementById('teleport-x').value) || x_pos;
            const newY = parseFloat(document.getElementById('teleport-y').value) || y_pos;
            // Teleport player
            
            if (settings.movementMode === 'grid') {
                x_pos = targetX = Math.floor(newX / block_size) * block_size + block_size / 2;
                y_pos = targetY = Math.floor(newY / block_size) * block_size + block_size / 2;
            } else {
                x_pos = targetX = newX;
                y_pos = targetY = newY;
            }

            // Close panel
            dialog.remove();
            overlay.remove();
            // Notify server
            if (socket && socket.connected) {
                socket.emit("move", { x: targetX, y: targetY });
            }
            triggerWarpEffect();
        };
        
        document.getElementById('teleport-random').onclick = () => {
            let newX, newY;
            let safeSpotFound = false;
            let attempts = 0;
            const maxAttempts = 100;
            const groundLevel = Math.floor(window.worldHeight / 2);

            while (!safeSpotFound && attempts < maxAttempts) {
                // Random X across the entire world width, staying away from borders
                newX = radius + Math.random() * (window.worldWidth * block_size - 2 * radius);
                // Force Y to the surface level (the block just above the baseline terrain)
                newY = (groundLevel - 1) * block_size + block_size / 2;

                const tempGx = Math.floor(newX / block_size);
                const tempGy = Math.floor(newY / block_size);
                
                // Temporarily update world state at destination to trigger procedural chunk synthesis
                const originalX = x_pos, originalY = y_pos;
                const originalCamX = cameraX, originalCamY = cameraY;
                x_pos = newX; y_pos = newY;
                cameraX = x_pos - c.width / 2;
                cameraY = y_pos - c.height / 2;
                updateWorld(); 
                x_pos = originalX; y_pos = originalY;
                cameraX = originalCamX; cameraY = originalCamY;

                // Verify safety for both feet (target) and head (block above)
                const blockAtFeet = blocks_storage.find(b => b.gx === tempGx && b.gy === tempGy && !deadBlocks.has(b.id));
                const blockAtHead = blocks_storage.find(b => b.gx === tempGx && b.gy === tempGy - 1 && !deadBlocks.has(b.id));
                
                const isFeetSafe = !blockAtFeet || (!blockAtFeet.is_solid && blockAtFeet.type !== "bomb");
                const isHeadSafe = !blockAtHead || (!blockAtHead.is_solid && blockAtHead.type !== "bomb");

                if (isFeetSafe && isHeadSafe) {
                    safeSpotFound = true;
                }
                attempts++;
            }
            
            // Fallback to the authoritative respawn anchor if no surface spot found
            const jumpX = safeSpotFound ? newX : window.respawnPoint.x;
            const jumpY = safeSpotFound ? newY : window.respawnPoint.y;
            
            if (settings.movementMode === 'grid') {
                x_pos = targetX = Math.floor(jumpX / block_size) * block_size + block_size / 2;
                y_pos = targetY = Math.floor(jumpY / block_size) * block_size + block_size / 2;
            } else {
                x_pos = targetX = jumpX;
                y_pos = targetY = jumpY;
            }

            dialog.remove();
            overlay.remove();
            if (socket && socket.connected) {
                socket.emit("move", { x: targetX, y: targetY });
            }
            triggerWarpEffect();
            // Small visual feedback
            rewards_storage.push({ x: jumpX, y: jumpY, amount: "SURFACE WARP", opacity: 1, scale: 2.0 });
        };

        document.getElementById('set-respawn-btn').onclick = () => {
            window.respawnPoint = { x: x_pos, y: y_pos };
            saveGameData();
            alert(`Respawn anchor fixed at X: ${Math.round(x_pos)}, Y: ${Math.round(y_pos)}`);
            dialog.remove();
            overlay.remove();
        };

        document.getElementById('teleport-cancel').onclick = () => {
            dialog.remove();
            overlay.remove();
        };
    }

    // --- 10. SOUND & ANIMATION EFFECTS ---
    function playDamageSound() {
        try {
            // Try to find existing audio element for damage
            let damageAudio = document.getElementById('damage-sound');
            if (!damageAudio) {
                // Create damage sound using existing audio
                damageAudio = document.getElementById('access-denied') || document.getElementById('wrong-sound');
                if (!damageAudio) {
                    // Fallback: create a simple beep sound using Web Audio API
                    if (window.audioContext) {
                        const now = window.audioContext.currentTime;
                        const osc = window.audioContext.createOscillator();
                        const gain = window.audioContext.createGain();
                        osc.connect(gain);
                        gain.connect(window.audioContext.destination);
                        osc.frequency.setValueAtTime(200, now);
                        osc.frequency.linearRampToValueAtTime(100, now + 0.1);
                        gain.gain.setValueAtTime(0.3, now);
                        gain.gain.linearRampToValueAtTime(0, now + 0.1);
                        osc.start(now);
                        osc.stop(now + 0.1);
                    }
                } else {
                    damageAudio.currentTime = 0;
                    damageAudio.play().catch(e => console.log('Audio play failed:', e));
                }
            } else {
                damageAudio.currentTime = 0;
                damageAudio.play().catch(e => console.log('Audio play failed:', e));
            }
        } catch(e) {
            console.log('Error playing damage sound:', e);
        }
    }

    function triggerHeartReductionFlash() {
        window.heartFlashTime = Date.now();
        // Add visual feedback - red tint to canvas and flash hearts
        const canvas = document.getElementById('gameCanvas');
        if (canvas) {
            canvas.style.filter = 'drop-shadow(0 0 30px rgba(255, 0, 0, 0.6))';
            setTimeout(() => {
                canvas.style.filter = 'none';
            }, 200);
        }
        // Also flash the hearts red briefly
        const heartFlashDuration = 300;
        setTimeout(() => {
            window.heartFlashTime = 0; // Reset after flash
        }, heartFlashDuration);
    }

    // --- 12. RENDERING ENGINE ---
    function draw() {
        if (!ctx || !c || isNaN(x_pos) || isNaN(y_pos)) return;
        
        if (window.screenShake > 0) {
            window.screenShake *= 0.9;
            if (window.screenShake < 0.1) window.screenShake = 0;
        }

        // Calculate velocity vectors at the start so they are accessible to all rendering logic (Player, Compass, etc.)
        const moveVX = targetX - x_pos;
        const moveVY = targetY - y_pos;

        x_pos += (targetX - x_pos) * 0.25;
        y_pos += (targetY - y_pos) * 0.25;
        cameraX = Math.floor(x_pos - c.width / 2) + (Math.random() - 0.5) * window.screenShake;
        cameraY = Math.floor(y_pos - c.height / 2) + (Math.random() - 0.5) * window.screenShake;
        ctx.imageSmoothingEnabled = false; // Remove blur for sharp textures
        
        updateWorld();
        drawBackground();
        drawWeather();

        // --- Aiming Reticle ---
        if (window.player_weapon && !window.isWorldLoading && gameActive) {
            ctx.save();
            const rx = (window.aimX || (x_pos + (window.playerFacingDir || 1) * 50)) - cameraX;
            const ry = (window.aimY || (y_pos - 1.5 * radius)) - cameraY;
            
            ctx.strokeStyle = "rgba(0, 255, 255, 0.8)";
            ctx.lineWidth = 2;
            ctx.shadowBlur = 5;
            ctx.shadowColor = "#00ffff";
            ctx.beginPath();
            ctx.arc(rx, ry, 8, 0, Math.PI * 2);
            ctx.moveTo(rx - 12, ry); ctx.lineTo(rx + 12, ry);
            ctx.moveTo(rx, ry - 12); ctx.lineTo(rx, ry + 12);
            ctx.stroke();
            ctx.restore();
        }

        // --- MAINTENANCE MODE INDICATOR ---
        if (window.maintenanceActive && window.currentSeedDisplay === "lobby") {
            ctx.save();
            const floorX = (17 * block_size) - cameraX;
            const floorY = (20 * block_size) - cameraY;
            const flicker = Math.sin(Date.now() / 100) > 0;
            
            ctx.font = "900 40px monospace";
            ctx.textAlign = "center";
            ctx.fillStyle = flicker ? "rgba(255, 0, 0, 0.3)" : "rgba(100, 0, 0, 0.1)";
            ctx.fillText("🚨 SYSTEM LOCKDOWN 🚨", floorX + block_size, floorY + 2); // Shadow
            
            ctx.fillStyle = flicker ? "#ff0000" : "#550000";
            ctx.fillText("🚨 SYSTEM LOCKDOWN 🚨", floorX + block_size, floorY);
            ctx.restore();
        }

        // --- DEFINITIVE UNIVERSE LOADING SCREEN ---
        if (window.isWorldLoading) {
            // Process synthesis queue: generate chunks asynchronously
            if (window.synthesisQueue && window.synthesisQueue.length > 0) {
                // Synthesize chunks in batches to maintain responsiveness
                const batchSize = 3; 
                for(let i = 0; i < batchSize && window.synthesisQueue.length > 0; i++) {
                    const item = window.synthesisQueue.shift();
                    generateChunk(item.cx, item.cy, item.groundLevel);
                    window.synthesizedCount++;
                }
            }

            const synthProgress = window.totalSynthesisGoal > 0 ? (window.synthesizedCount / window.totalSynthesisGoal) : 1;
            const elapsed = Date.now() - (window.worldLoadingStart || Date.now());
            // Weighted progress ensures stable UI even with instant synthesis
            const timeProgress = Math.min(1, elapsed / 1500);
            const progress = Math.min(synthProgress, timeProgress);
            
            ctx.fillStyle = "#000000";
            ctx.fillRect(0, 0, c.width, c.height);
            
            // High-Tech Segmented Progress Bar
            const barW = 300, barH = 24;
            const barX = (c.width - barW) >> 1;
            const barY = (c.height >> 1) + 20;
            const segments = 12;
            const segW = (barW / segments) - 4;

            for(let i=0; i<segments; i++) {
                ctx.fillStyle = (progress > (i/segments)) ? "#00ff00" : "#113311";
                ctx.fillRect(barX + (i * (segW + 4)), barY, segW, barH);
            }
            
            ctx.fillStyle = "#00ff00";
            ctx.font = "900 24px monospace";
            ctx.textAlign = "center";
            ctx.globalAlpha = 0.7 + 0.3 * Math.sin(Date.now() / 150);
            ctx.fillText("GENERATING WORLD...", c.width / 2, c.height / 2 - 20);

            // Show DOM "Enter Universe" panel when progress is 100%
            if (progress >= 1) {
                document.getElementById('universe-link-panel').style.display = 'block';
            } else {
                ctx.font = "bold 12px monospace";
                const synthLabel = (window.synthesisQueue && window.synthesisQueue.length > 0) ? 
                    `SYNTHESIZING: ${window.synthesizedCount}/${window.totalSynthesisGoal} CHUNKS` : 
                    `CALIBRATING UNIVERSE: ${(progress * 100) | 0}%`;
                ctx.fillText(synthLabel, c.width / 2, barY + 45);
                document.getElementById('universe-link-panel').style.display = 'none';
            }

            ctx.globalAlpha = 1;
            return; // Halt regular rendering during load
        }

        // --- DRAW FINITE WORLD BORDERS (Forcefield) ---
        ctx.save();
        const borderAlpha = 0.3 + Math.sin(Date.now() / 200) * 0.15;
        ctx.lineWidth = 15;
        ctx.strokeStyle = `rgba(0, 255, 255, ${borderAlpha})`;
        ctx.shadowBlur = 25;
        ctx.shadowColor = "#00ffff";
        
        const bLeft = 0 - cameraX;
        const bRight = (window.worldWidth * block_size) - cameraX;
        const bTop = 0 - cameraY;
        const bBottom = (window.worldHeight * block_size) - cameraY;

        ctx.beginPath();
        // Left Border
        if (bLeft > -50 && bLeft < c.width + 50) { ctx.moveTo(bLeft, 0); ctx.lineTo(bLeft, c.height); }
        // Right Border
        if (bRight > -50 && bRight < c.width + 50) { ctx.moveTo(bRight, 0); ctx.lineTo(bRight, c.height); }
        // Top Border
        if (bTop > -50 && bTop < c.height + 50) { ctx.moveTo(0, bTop); ctx.lineTo(c.width, bTop); }
        // Bottom Border
        if (bBottom > -50 && bBottom < c.height + 50) { ctx.moveTo(0, bBottom); ctx.lineTo(c.width, bBottom); }
        ctx.stroke();
        
        ctx.shadowBlur = 0;
        ctx.restore();


        // Reset canvas state to ensure clean rendering
        ctx.globalAlpha = 1;
        ctx.globalCompositeOperation = 'source-over';

        // --- PERFORMANCE OPTIMIZATION: Pre-calculate culling bounds with margin ---
        const cullMargin = block_size + 30;  // Extra margin to catch off-screen rendering
        const viewMinX = -cullMargin;
        const viewMaxX = c.width + cullMargin;
        const viewMinY = -cullMargin;
        const viewMaxY = c.height + cullMargin;

        if (!settings.clearWorld) {
            const startCx = Math.floor(cameraX / (block_size * CHUNK_SIZE)) - 1;
            const endCx = Math.floor((cameraX + c.width) / (block_size * CHUNK_SIZE)) + 1;
            const startCy = Math.floor(cameraY / (block_size * CHUNK_SIZE)) - 1;
            const endCy = Math.floor((cameraY + c.height) / (block_size * CHUNK_SIZE)) + 1;

            for (let cx = startCx; cx <= endCx; cx++) {
                for (let cy = startCy; cy <= endCy; cy++) {
                    const chunk = window.worldChunks.get(`${cx},${cy}`);
                    if (!chunk) continue;
                    for (let i = 0; i < chunk.length; i++) {
                        const block = chunk[i];
                        if (deadBlocks.has(block.id)) continue;

            const bx = block.x - cameraX;
            const by = block.y - cameraY;
            
            if (bx < viewMinX || bx > viewMaxX || by < viewMinY || by > viewMaxY) continue;

            ctx.save(); 
            ctx.globalAlpha = block.opacity;

            // Define fbx and fby inside the loop to prevent ReferenceErrors
            const fbx = Math.round(bx);
            const fby = Math.round(by);
            if (!settings.lowDetail && ["dirt", "stone", "solid", "brick", "plank", "diamond", "tycoon", "orb", "heal", "portal", "rip", "chest", "wood", "brick_wall", "window", "door", "trapdoor", "cash", "ladder", "spawn_foundation"].includes(block.type)) {

            // --- CAMERA-DEPENDENT DEPTH RENDERING (Smooth Blockheads-style) ---
            // Depth faces show smoothly based on camera angle relative to block
            const depthOffset = 12;
            const shiftX = 0;
            const shiftY = -depthOffset;  // For top/left/right faces (go up)
            const shiftYBottom = depthOffset;  // For bottom face (go down when viewing from below)
            
            const blockCenterX = block.x + block_size / 2;
            const blockCenterY = block.y + block_size / 2;
            
            // Calculate camera-to-block vector (direction from camera to block center)
            const toCamX = blockCenterX - cameraX;
            const toCamY = blockCenterY - cameraY;
            const camDist = Math.hypot(toCamX, toCamY);
            
            // Normalize camera vector
            const camDirX = camDist > 0 ? toCamX / camDist : 0;
            const camDirY = camDist > 0 ? toCamY / camDist : 0;
            
            // Calculate smooth visibility for each face using dot product with face normals
            // Smooth fade from 0 to 1 (no minimum threshold for proper fade-out)
            // Right face normal points right (1, 0)
            const rightVisibility = Math.max(0, camDirX);
            // Left face normal points left (-1, 0)
            const leftVisibility = Math.max(0, -camDirX);
            // Top face normal points down (0, 1)
            const topVisibility = Math.max(0, camDirY);
            // Bottom face normal points up (0, -1)
            const bottomVisibility = Math.max(0, -camDirY);

            // Determine block color for depth faces
            let depthColor = "#2a2a2a";
            if (block.type === "cash") depthColor = "hsl(125, 30%, 18%)";
            else if (block.type === "solid") depthColor = "#111111";
            else if (block.type === "brick") depthColor = "#4a1a1a";
            else if (block.type === "wood") depthColor = "#3a1a08";
            else if (block.type === "plank") depthColor = "#6b5310";
            else if (block.type === "diamond") depthColor = "#004444";
            else if (block.type === "tycoon") depthColor = "#553300";
            else if (block.type === "orb") depthColor = "#004444";
            else if (block.type === "heal") depthColor = "#551111";
            else if (block.type === "portal") depthColor = "#220022";
            else if (block.type === "rip") depthColor = "#101010";
            else if (block.type === "chest") depthColor = "#2a0a00";
            else if (block.type === "stone") depthColor = "#444444";
            else if (block.type === "brick_wall") depthColor = block.color ? block.color.replace(/[0-9a-f]{2}$/i, match => {
                const val = parseInt(match, 16) - 60;
                return Math.max(0, val).toString(16).padStart(2, '0');
            }) : "#100005";
            else if (block.type === "window") depthColor = "#004466";
            else if (block.type === "door" || block.type === "trapdoor") depthColor = "#2a1a0a";
            else if (block.type === "ladder") depthColor = "#3a1a08";
            else if (block.type === "spawn_foundation") depthColor = "#111111";

            if (["dirt", "solid", "brick", "plank", "diamond", "tycoon", "orb", "heal", "portal", "rip", "chest", "stone", "wood", "brick_wall", "window", "door", "trapdoor", "cash", "ladder", "spawn_foundation"].includes(block.type)) {
                // Optimized neighbor lookups using activeChunks Set
                const hasRightBlock = activeChunks.has(`${block.gx + 1},${block.gy}`) && !deadBlocks.has(`${block.gx + 1},${block.gy}`);
                const hasBottomBlock = activeChunks.has(`${block.gx},${block.gy + 1}`) && !deadBlocks.has(`${block.gx},${block.gy + 1}`);
                const hasLeftBlock = activeChunks.has(`${block.gx - 1},${block.gy}`) && !deadBlocks.has(`${block.gx - 1},${block.gy}`);
                const hasTopBlock = activeChunks.has(`${block.gx},${block.gy - 1}`) && !deadBlocks.has(`${block.gx},${block.gy - 1}`);
                
                const hasTopLeftBlock = activeChunks.has(`${block.gx - 1},${block.gy - 1}`) && !deadBlocks.has(`${block.gx - 1},${block.gy - 1}`);
                const hasTopRightBlock = activeChunks.has(`${block.gx + 1},${block.gy - 1}`) && !deadBlocks.has(`${block.gx + 1},${block.gy - 1}`);
                const hasBottomLeftBlock = activeChunks.has(`${block.gx - 1},${block.gy + 1}`) && !deadBlocks.has(`${block.gx - 1},${block.gy + 1}`);
                const hasBottomRightBlock = activeChunks.has(`${block.gx + 1},${block.gy + 1}`) && !deadBlocks.has(`${block.gx + 1},${block.gy + 1}`);
                
                // RIGHT FACE - Smooth visibility based on camera direction (fade to 0)
                if (!hasRightBlock && rightVisibility > 0) {
                    ctx.save();
                    ctx.fillStyle = depthColor;
                    ctx.globalAlpha = block.opacity * rightVisibility * 0.7;
                    ctx.beginPath();
                    ctx.moveTo(fbx + block_size, fby);
                    ctx.lineTo(fbx + block_size + depthOffset, fby + shiftY);
                    ctx.lineTo(fbx + block_size + depthOffset, fby + block_size + shiftY);
                    ctx.lineTo(fbx + block_size, fby + block_size);
                    ctx.fill();
                    ctx.globalAlpha = block.opacity;
                    ctx.restore();
                }
                
                // LEFT FACE - Smooth visibility based on camera direction (fade to 0)
                if (!hasLeftBlock && leftVisibility > 0) {
                    ctx.save();
                    ctx.fillStyle = depthColor;
                    ctx.globalAlpha = block.opacity * leftVisibility * 0.7;
                    ctx.beginPath();
                    ctx.moveTo(fbx, fby);
                    ctx.lineTo(fbx - depthOffset, fby + shiftY);
                    ctx.lineTo(fbx - depthOffset, fby + block_size + shiftY);
                    ctx.lineTo(fbx, fby + block_size);
                    ctx.fill();
                    ctx.globalAlpha = block.opacity;
                    ctx.restore();
                }
                
                // BOTTOM FACE - Smooth visibility based on camera angle (offset extends downward when looking from below)
                if (!hasBottomBlock && bottomVisibility > 0) {
                    ctx.save();
                    ctx.fillStyle = depthColor;
                    ctx.globalAlpha = block.opacity * bottomVisibility * 0.65;
                    
                    // Occlusion depends on camera angle relative to direct bottom neighbors and diagonals
                    // Left occlusion: when hasLeftBlock and camera looking right, or hasBottomLeftBlock and camera at angle
                    const leftOcclusionFactor = ((hasLeftBlock && camDirX > 0) || (hasBottomLeftBlock && camDirX > 0)) ? Math.max(0, camDirX) : 0;
                    const rightOcclusionFactor = ((hasRightBlock && camDirX < 0) || (hasBottomRightBlock && camDirX < 0)) ? Math.max(0, -camDirX) : 0;
                    
                    ctx.beginPath();
                    
                    // Left point - smoothly occluded based on camera direction
                    const leftStart = fbx + (block_size * leftOcclusionFactor * 0.5);
                    const leftDepth = fbx + depthOffset + (block_size * leftOcclusionFactor * 0.5);
                    ctx.moveTo(leftStart, fby + block_size);
                    ctx.lineTo(leftDepth, fby + block_size + shiftYBottom);
                    
                    // Right point - smoothly occluded based on camera direction
                    const rightEnd = fbx + block_size - (block_size * rightOcclusionFactor * 0.5);
                    const rightDepth = fbx + block_size + depthOffset - (block_size * rightOcclusionFactor * 0.5);
                    ctx.lineTo(rightDepth, fby + block_size + shiftYBottom);
                    ctx.lineTo(rightEnd, fby + block_size);
                    
                    ctx.fill();
                    ctx.globalAlpha = block.opacity;
                    ctx.restore();
                }
                
                // TOP FACE - Smooth visibility based on camera angle
                if (!hasTopBlock && topVisibility > 0) {
                    ctx.save();
                    ctx.fillStyle = depthColor;
                    ctx.globalAlpha = block.opacity * topVisibility * 0.75;
                    
                    // Occlusion: Hide RIGHT edge when hasRightBlock AND hasTopRightBlock (neighbors blocking view)
                    // Hide LEFT edge when hasLeftBlock AND hasTopLeftBlock (neighbors blocking view)
                    const leftOcclusionFactor = (hasLeftBlock && hasTopLeftBlock) ? Math.max(0, -camDirX) : 0;
                    const rightOcclusionFactor = (hasRightBlock && hasTopRightBlock) ? Math.max(0, camDirX) : 0;
                    
                    ctx.beginPath();
                    
                    // Left point - occluded when left neighbors block it
                    const leftStart = fbx + (block_size * leftOcclusionFactor * 0.5);
                    const leftDepth = fbx + depthOffset + (block_size * leftOcclusionFactor * 0.5);
                    ctx.moveTo(leftStart, fby);
                    ctx.lineTo(leftDepth, fby + shiftY);
                    
                    // Right point - occluded when right neighbors block it
                    const rightEnd = fbx + block_size - (block_size * rightOcclusionFactor * 0.5);
                    const rightDepth = fbx + block_size + depthOffset - (block_size * rightOcclusionFactor * 0.5);
                    ctx.lineTo(rightDepth, fby + shiftY);
                    ctx.lineTo(rightEnd, fby);
                    
                    ctx.fill();
                    ctx.globalAlpha = block.opacity;
                    ctx.restore();
                }
            }
            }

            const midX = bx + block_size / 2;
            const midY = by + block_size / 2;
            
            // ENSURE FRONT FACES ARE FULLY OPAQUE
            ctx.globalAlpha = block.opacity;
            
            // Draw Front Face (Main Block)
            // Slightly inset the front face to show the 3D edges
            const faceSize = block_size;
            const fx = bx;
            const fy = by;
            
            if (block.type === "dirt") {
                ctx.save();
                // Dirt Base
                ctx.fillStyle = "#5d3a1a";
                ctx.fillRect(fbx, fby, block_size, block_size);
                // Organic Grit/Root texture
                ctx.fillStyle = "rgba(0,0,0,0.15)";
                for(let i=0; i<6; i++) {
                    const sx = (i * 7 + block.gx) % block_size;
                    const sy = (i * 13 + block.gy) % block_size;
                    ctx.fillRect(fbx + sx, fby + sy, 3, 2);
                }
                ctx.strokeStyle = "rgba(0,0,0,0.2)";
                ctx.strokeRect(fbx, fby, block_size, block_size);
                ctx.restore(); // Restore Inner
                ctx.restore(); // Restore Outer Viewport
                continue; // FIX: Never use return inside the block loop
            }

            if (block.type === "stone") {
                // --- RESTORED CLASSIC STONE TEXTURE ---
                const sGrad = ctx.createLinearGradient(fbx, fby, fbx + block_size, fby + block_size);
                sGrad.addColorStop(0, "#999");
                sGrad.addColorStop(1, "#444");
                ctx.fillStyle = sGrad;
                ctx.fillRect(fbx, fby, block_size, block_size);
                // Internal beveled details
                ctx.strokeStyle = "rgba(255,255,255,0.2)";
                ctx.strokeRect(fbx + 2, fby + 2, block_size - 4, block_size - 4);
                ctx.strokeStyle = "rgba(0,0,0,0.3)";
                ctx.strokeRect(fbx + 1, fby + 1, block_size - 2, block_size - 2);
                ctx.restore();
                continue; // Balanced: stone has no inner save
            }

            if (block.type === "wood") {
                const wGrad = ctx.createLinearGradient(fbx, fby, fbx + block_size, fby + block_size);
                wGrad.addColorStop(0, "#8b4513");
                wGrad.addColorStop(1, "#5d2906");
                ctx.fillStyle = wGrad;
                ctx.fillRect(fbx, fby, block_size, block_size);
                // Vertical Grain details
                ctx.strokeStyle = "rgba(61, 26, 4, 0.4)";
                ctx.lineWidth = 2;
                for(let i=1; i<4; i++) {
                    ctx.beginPath();
                    ctx.moveTo(fbx + (block_size/4)*i, fby);
                    ctx.lineTo(fbx + (block_size/4)*i + Math.sin(i)*5, fby + block_size);
                    ctx.stroke();
                }
                ctx.restore(); // Restore Outer
                continue;
            }

            // --- INTERIOR ROOM BACKWALL RENDERING (Plank Pattern) ---
            if (block.has_backwall || block.type === "brick_backwall") {
                ctx.save();
                ctx.beginPath();
                ctx.rect(fbx, fby, block_size, block_size);
                ctx.clip();

                // Plank textured backwall (instead of brick)
                // Base wood color
                ctx.fillStyle = "#deb887";
                ctx.fillRect(fbx, fby, block_size, block_size);
                
                // Vertical plank stripes for depth
                ctx.strokeStyle = "#8b6914";
                ctx.lineWidth = 2;
                for(let i = fbx + 4; i < fbx + block_size; i += 6) {
                    ctx.beginPath();
                    ctx.moveTo(i, fby);
                    ctx.lineTo(i, fby + block_size);
                    ctx.stroke();
                }
                
                // Subtle wood grain
                ctx.strokeStyle = "rgba(139, 105, 20, 0.3)";
                ctx.lineWidth = 1;
                for(let y = fby; y < fby + block_size; y += 8) {
                    ctx.beginPath();
                    ctx.moveTo(fbx, y);
                    ctx.lineTo(fbx + block_size, y);
                    ctx.stroke();
                }

                ctx.restore();

                // Terminate if this block is ONLY a backwall shell (no overlaying item)
                if (block.type === "brick_backwall") {
                    ctx.restore(); continue;
                }
            }

            if (block.type === "leaf") {
                ctx.save();
                ctx.fillStyle = "#2d5a27";
                // Checkerboard gaps for light penetration (Blockheads style)
                for (let lx = 0; lx < block_size; lx += 4) {
                    for (let ly = 0; ly < block_size; ly += 4) {
                        // Deterministic pattern based on grid pos
                        if ((lx * 3 + ly * 7 + block.gx + block.gy) % 5 !== 0) {
                            ctx.fillRect(fbx + lx, fby + ly, 4, 4);
                        }
                    }
                }
                ctx.strokeStyle = "rgba(0,0,0,0.2)";
                ctx.strokeRect(fbx, fby, block_size, block_size);
                ctx.restore(); // Restore Inner
                ctx.restore(); continue; // Restore Outer
            }

            if (block.type === "chest") {
                ctx.save();
                // Box shadow/depth
                ctx.fillStyle = "rgba(0,0,0,0.3)";
                ctx.fillRect(fbx + 2, fby + 10, block_size - 4, block_size - 10);
                // Main Body
                ctx.fillStyle = "#5d2906";
                ctx.fillRect(fbx + 2, fby + 8, block_size - 4, block_size - 10);
                // Lid
                ctx.fillStyle = "#8b4513";
                ctx.fillRect(fbx, fby + 4, block_size, 8);
                // Lock
                ctx.fillStyle = "#ffd700";
                ctx.fillRect(fbx + block_size * 0.4, fby + 10, block_size * 0.2, 4);
                ctx.strokeStyle = "#ffd700"; ctx.lineWidth = 1;
                ctx.strokeRect(fbx, fby + 4, block_size, 8);
                ctx.restore(); // Restore Inner
                ctx.restore(); continue; // Restore Outer
            }

            if (block.type === "window") {
                ctx.save();
                // Glass is NOT breakable - show solid appearance
                ctx.fillStyle = "rgba(135, 206, 235, 0.8)"; // Slightly opaque sky blue
                ctx.fillRect(fbx, fby, block_size, block_size);
                // Frame
                ctx.strokeStyle = "#666666"; ctx.lineWidth = 3;
                ctx.strokeRect(fbx, fby, block_size, block_size);
                // Glass pane grid
                ctx.strokeStyle = "#888888"; ctx.lineWidth = 1;
                ctx.beginPath();
                ctx.moveTo(fbx + block_size / 2, fby);
                ctx.lineTo(fbx + block_size / 2, fby + block_size);
                ctx.moveTo(fbx, fby + block_size / 2);
                ctx.lineTo(fbx + block_size, fby + block_size / 2);
                ctx.stroke();
                // Glass glare detail
                ctx.fillStyle = "rgba(255,255,255,0.2)";
                ctx.fillRect(fbx + 2, fby + 2, block_size - 4, 8);
                ctx.restore(); // Restore Inner
                ctx.restore(); continue; // Restore Outer
            }

            if (block.type === "door") {
                ctx.save();
                
                // Animate door opening/closing with state tracking
                if (!block.swingAngle) block.swingAngle = 0;
                if (block.state === 'open') {
                    const targetAngle = 95;
                    block.swingAngle += (targetAngle - block.swingAngle) * 0.15;  // Smooth animation
                } else {
                    block.swingAngle += (0 - block.swingAngle) * 0.15;  // Smooth return to closed
                }
                
                // Create clipping region so door doesn't overlap other blocks
                ctx.beginPath();
                ctx.rect(fbx, fby, block_size, block_size * 2);
                ctx.clip();
                
                // Apply 3D rotation from left hinge at top
                const hingeX = fbx;
                const hingeY = fby;
                
                // Draw with perspective - show depth when opened
                ctx.translate(hingeX, hingeY);
                ctx.rotate(block.swingAngle * Math.PI / 180);
                ctx.translate(-hingeX, -hingeY);
                
                // Draw 2-block tall door with 3D effect
                // Main door body
                ctx.fillStyle = "#8b4513";
                ctx.fillRect(fbx, fby, block_size, block_size * 2);
                
                // Add 3D depth effect based on swing angle - darker on the opening edge
                const depthShade = Math.abs(Math.sin(block.swingAngle * Math.PI / 180)) * 0.25;
                ctx.fillStyle = `rgba(0, 0, 0, ${0.15 + depthShade})`;
                ctx.fillRect(fbx + block_size * 0.05, fby, block_size * 0.1, block_size * 2);
                
                // Door outline
                ctx.strokeStyle = "#654321";
                ctx.lineWidth = 2;
                ctx.strokeRect(fbx, fby, block_size, block_size * 2);
                
                // Upper panel (top block) - shows wood grain
                ctx.fillStyle = "#a0622b";
                ctx.fillRect(fbx + 3, fby + 4, block_size - 6, block_size - 8);
                ctx.strokeStyle = "#8b5a2b";
                ctx.lineWidth = 1;
                ctx.strokeRect(fbx + 3, fby + 4, block_size - 6, block_size - 8);
                
                // Lower panel (bottom block)
                ctx.fillStyle = "#a0622b";
                ctx.fillRect(fbx + 3, fby + block_size + 4, block_size - 6, block_size - 8);
                ctx.strokeStyle = "#8b5a2b";
                ctx.strokeRect(fbx + 3, fby + block_size + 4, block_size - 6, block_size - 8);
                
                // Hinges (left side) - only 2 for 2-block door
                ctx.fillStyle = "#c0c0c0";
                ctx.fillRect(fbx + 1, fby + 8, 4, 6);
                ctx.fillRect(fbx + 1, fby + block_size + 6, 4, 6);
                
                // Hinge depth effect
                ctx.fillStyle = "#808080";
                ctx.fillRect(fbx + 1.5, fby + 8.2, 3, 2);
                ctx.fillRect(fbx + 1.5, fby + block_size + 6.2, 3, 2);
                
                // Door handle (right side) - centered vertically, rotates with door
                const handleRotation = (block.swingAngle * Math.PI / 180) * 0.5;
                ctx.save();
                ctx.translate(fbx + block_size - 3, fby + block_size);
                ctx.rotate(handleRotation);
                ctx.fillStyle = "#ffd700";
                ctx.beginPath();
                ctx.arc(0, 0, 3, 0, Math.PI * 2);
                ctx.fill();
                ctx.strokeStyle = "#cc9900";
                ctx.lineWidth = 1;
                ctx.stroke();
                ctx.restore();
                
                ctx.restore(); // Restore Inner
                ctx.restore(); continue; // Restore Outer
            }

            if (block.type === "trapdoor") {
                ctx.save();
                
                // Calculate smooth swing animation (vertical opening)
                if (!block.swingAngle) block.swingAngle = 0;
                if (block.state === 'open') {
                    const targetAngle = 85;
                    block.swingAngle += (targetAngle - block.swingAngle) * 0.15;  // Smooth animation
                } else {
                    block.swingAngle += (0 - block.swingAngle) * 0.15;  // Smooth return to closed
                }
                
                const openAngle = block.swingAngle * Math.PI / 180;
                const perspectiveDepth = Math.sin(openAngle) * 0.5;  // 0 to 0.5 scale
                
                // Trapdoor base - darker wood
                ctx.fillStyle = "#5d3a1a";
                ctx.fillRect(fbx, fby, block_size, block_size);
                
                // Draw recessed underside when opening (vertical perspective)
                if (block.swingAngle > 5) {
                    // Draw dark underside showing it's opening upward
                    const undersideHeight = perspectiveDepth * block_size * 0.4;
                    ctx.fillStyle = "#3a2410";
                    ctx.fillRect(fbx, fby + block_size - undersideHeight, block_size, undersideHeight);
                }
                
                // Top surface with wood texture - compresses as it opens
                ctx.fillStyle = "#7a4c24";
                const topSurfaceHeight = Math.max(2, block_size * (1 - perspectiveDepth * 0.3));
                ctx.fillRect(fbx, fby, block_size, topSurfaceHeight);
                
                // Lighter wood tones for contrast
                ctx.fillStyle = "#8b5a2b";
                const lightStripeHeight = block_size / 4;
                for (let i = 0; i < 4; i++) {
                    if (i % 2 === 0) {
                        ctx.fillRect(fbx, fby + i * lightStripeHeight, block_size, lightStripeHeight / 2);
                    }
                }
                
                // Handles on edges - raised appearance
                ctx.fillStyle = "#a0652a";
                ctx.fillRect(fbx + 3, fby + 4, block_size - 6, 4);
                ctx.fillRect(fbx + 3, fby + block_size - 8, block_size - 6, 4);
                // Handle highlights
                ctx.fillStyle = "#d9a876";
                ctx.fillRect(fbx + 3, fby + 4, block_size - 6, 2);
                ctx.fillRect(fbx + 3, fby + block_size - 8, block_size - 6, 2);
                
                // Border with depth
                ctx.strokeStyle = "#3a2410";
                ctx.lineWidth = 2;
                ctx.strokeRect(fbx, fby, block_size, block_size);
                
                // Inner border for depth
                ctx.strokeStyle = "rgba(255, 255, 255, 0.1)";
                ctx.lineWidth = 1;
                ctx.strokeRect(fbx + 2, fby + 2, block_size - 4, block_size - 4);
                
                // Show darkness underneath when opening
                if (block.swingAngle > 15) {
                    ctx.fillStyle = "rgba(0, 0, 0, 0.5)";
                    const shadowHeight = Math.sin(openAngle) * block_size * 0.5;
                    ctx.fillRect(fbx + 2, fby + block_size - 2, block_size - 4, shadowHeight);
                }
                
                ctx.restore(); // Restore Inner
                ctx.restore(); continue; // Restore Outer
            }

            if (block.type === "ladder") {
                ctx.save();
                // Nice wood texture
                ctx.fillStyle = "#8b4513";
                // Rails
                ctx.fillRect(fbx + block_size * 0.1, fby, block_size * 0.15, block_size);
                ctx.fillRect(fbx + block_size * 0.75, fby, block_size * 0.15, block_size);
                // Rungs
                ctx.fillStyle = "#a0522d";
                for(let i=1; i<4; i++) {
                    ctx.fillRect(fbx + block_size * 0.1, fby + (block_size/4)*i - 2, block_size * 0.8, 4);
                }
                ctx.restore(); // Restore Inner
                ctx.restore(); continue; // Restore Outer
            }

            if (block.type === "spawn_foundation") {
                 ctx.save();
                 ctx.beginPath(); ctx.rect(fbx, fby, block_size, block_size);
                 ctx.clip();
                 ctx.globalAlpha = 1;
                 const foundationGrad = ctx.createLinearGradient(fbx, fby, fbx + block_size, fby + block_size);
                 foundationGrad.addColorStop(0, "#4a4a4a");
                 foundationGrad.addColorStop(0.5, "#2a2a2a");
                 foundationGrad.addColorStop(1, "#0a0a0a");
                 ctx.fillStyle = foundationGrad;
                 ctx.fillRect(fbx, fby, block_size, block_size);
                 ctx.strokeStyle = "rgba(0,0,0,0.8)";
                 ctx.lineWidth = 1; ctx.strokeRect(fbx, fby, block_size, block_size);
                 ctx.restore();
                 ctx.restore(); continue;
            }

            if (block.type === "brick_wall") {
                ctx.save();
                const wallColor = block.color || "#3a1515";
                // Exterior brick wall with subtle texture
                ctx.fillStyle = wallColor;
                ctx.fillRect(fbx, fby, block_size, block_size);
                // Mortar lines for texture depth
                ctx.strokeStyle = "rgba(0,0,0,0.3)"; 
                ctx.lineWidth = 1;
                ctx.strokeRect(fbx + 2, fby + 2, block_size - 4, block_size - 4);
                ctx.restore(); // Restore Inner
                ctx.restore(); continue; // Restore Outer
            }

            const depthGrad = ctx.createLinearGradient(fx, fy, fx + faceSize, fy + faceSize);
            const offsetSmall = block_size * 0.1;
            const offsetLarge = block_size * 0.8;
            if (block.type === "rip") {
                // Draw RIP tombstone
                ctx.fillStyle = block.color;
                ctx.fillRect(fbx, fby, block_size, block_size);
                ctx.strokeStyle = '#404040';
                ctx.lineWidth = 2;
                ctx.strokeRect(fbx, fby, block_size, block_size);
                ctx.fillStyle = '#2a2a2a';
                ctx.font = 'bold 12px sans-serif';
                ctx.textAlign = 'center';
                ctx.textBaseline = 'middle';
                ctx.fillText('R.I.P', midX, midY);
                
                // Show player name above the tombstone
                if (block.playerName) {
                    ctx.fillStyle = "rgba(255, 255, 255, 0.9)";
                    ctx.font = "bold 10px monospace";
                    ctx.fillText(block.playerName.toUpperCase(), midX, fby - 10);
                }
            } else if (block.type === "bomb") {
                const bombRadius = Math.max(12, Math.round(block_size * 0.35));
                const bombInner = Math.max(6, Math.round(block_size * 0.15));
                const bombGrad = ctx.createRadialGradient(midX, midY, bombInner, midX, midY, bombRadius);
                bombGrad.addColorStop(0, "#444");
                bombGrad.addColorStop(0.4, "#111");
                bombGrad.addColorStop(1, "#000");
                ctx.fillStyle = bombGrad;
                ctx.beginPath(); ctx.arc(midX, midY, bombRadius, 0, Math.PI * 2); ctx.fill();
                ctx.strokeStyle = settings.godMode ? "#00ff00" : "#cc3300"; ctx.lineWidth = 2; ctx.stroke();
                ctx.strokeStyle = "rgba(255,80,80,0.35)";
                ctx.lineWidth = 1;
                ctx.beginPath(); ctx.arc(midX, midY, Math.max(8, (block_size * 0.25) | 0), 0, Math.PI * 2); ctx.stroke();
            } else if (block.type === "portal") {
                const portalGrad = ctx.createRadialGradient(midX, midY, 0, midX, midY, block_size / 2);
                portalGrad.addColorStop(0, "#ffffff");
                portalGrad.addColorStop(0.3, "#ff00ff");
                portalGrad.addColorStop(0.6, "#800080");
                portalGrad.addColorStop(1, "#000000");
                ctx.fillStyle = portalGrad;
                ctx.fillRect(fbx, fby, block_size, block_size);
                ctx.strokeStyle = "#ff00ff";
                ctx.lineWidth = 3;
                ctx.strokeRect(fbx, fby, block_size, block_size);
                // Add swirling effect with more details
                ctx.strokeStyle = "rgba(255,0,255,0.8)";
                ctx.lineWidth = 4;
                const time = Date.now() / 200;
                for (let i = 0; i < 5; i++) {
                    const angle = time + i * Math.PI * 2 / 5;
                    const radius = block_size * (0.2 + 0.1 * Math.sin(time + i));
                    ctx.beginPath(); 
                    ctx.arc(midX + Math.cos(angle) * radius, midY + Math.sin(angle) * radius, block_size * 0.08, 0, Math.PI * 2);
                    ctx.stroke();
                }
                // Add inner rings
                ctx.strokeStyle = "rgba(128,0,128,0.6)";
                ctx.lineWidth = 2;
                ctx.beginPath();
                ctx.arc(midX, midY, block_size * 0.15, 0, Math.PI * 2);
                ctx.stroke();
                ctx.beginPath();
                ctx.arc(midX, midY, block_size * 0.25, 0, Math.PI * 2);
                ctx.stroke();
            // --- REFINED SOLID RENDERING PROTOCOL ---
            // Only apply generic solid textures to bedrock walls, bricks, and planks.
            // Other solid blocks (terrain) will fall through to their specific texture rendering.
            } else if (block.is_solid && ["solid", "brick", "plank"].includes(block.type)) {
                if (block.type === "plank") {
                    // Striped Wood Plank Pattern
                    ctx.save();
                    ctx.beginPath();
                    ctx.rect(Math.floor(bx), Math.floor(by), block_size, block_size);
                    ctx.clip();
                    
                    // Base wood color
                    ctx.fillStyle = "#deb887";
                    ctx.fillRect(fbx, fby, block_size, block_size);
                    
                    // Horizontal stripes for plank effect
                    ctx.strokeStyle = "#8b6914";
                    ctx.lineWidth = 2;
                    for(let i = fbx + 4; i < fbx + block_size; i += 6) {
                        ctx.beginPath();
                        ctx.moveTo(i, fby);
                        ctx.lineTo(i, fby + block_size);
                        ctx.stroke();
                    }
                    
                    // Subtle wood grain
                    ctx.strokeStyle = "rgba(139, 105, 20, 0.3)";
                    ctx.lineWidth = 1;
                    for(let y = fby; y < fby + block_size; y += 8) {
                        ctx.beginPath();
                        ctx.moveTo(fbx, y);
                        ctx.lineTo(fbx + block_size, y);
                        ctx.stroke();
                    }
                    
                    ctx.restore();
                } else if (block.type === "brick") {
                    // Fixed Brick Texture: No flashing/overlapping
                    ctx.save();
                    ctx.beginPath();
                    ctx.rect(Math.floor(bx), Math.floor(by), block_size, block_size);
                    ctx.clip();
                    
                    const brickRows = 4; 
                    const bH = faceSize / brickRows;
                    const bW = faceSize / 2;
                    ctx.fillStyle = "#3a1515"; // Darker Mortar
                    ctx.fillRect(fbx, fby, faceSize, faceSize);
                    
                    for(let r=0; r<brickRows; r++) {
                        let rowOffset = (r % 2 === 0) ? 0 : bW/2;
                        for(let cIdx=-1; cIdx<=2; cIdx++) {
                            ctx.fillStyle = block.houseBrickColor || "#8b3a3a";
                            ctx.fillRect((fbx + cIdx * bW + rowOffset + 1) | 0, (fby + r * bH + 1) | 0, (bW - 2) | 0, (bH - 2) | 0);
                        }
                    }
                    ctx.restore();
                } else {
                    // Stable Solid Block Rendering - No Flashing
                    ctx.save();
                    ctx.beginPath(); ctx.rect(fbx, fby, block_size, block_size);
                    ctx.clip(); // Prevent stretching/bleeding into other blocks
                    ctx.clip(); 
                    
                    // Stable rendering without flashing
                    ctx.globalAlpha = 1;
                    
                    depthGrad.addColorStop(0, "#4a4a4a");
                    depthGrad.addColorStop(0.5, "#2a2a2a");
                    depthGrad.addColorStop(1, "#0a0a0a");
                    ctx.fillStyle = depthGrad;
                    ctx.fillRect(fbx, fby, block_size, block_size);
                    
                    // Subtle dark red lines instead of flashing
                    ctx.strokeStyle = "rgba(100, 0, 0, 0.4)";
                    ctx.lineWidth = 1;
                    ctx.beginPath();
                    for(let i=0; i<=block_size*2; i+=8) {
                        ctx.moveTo(fbx + i, fby); 
                        ctx.lineTo(fbx + i - block_size, fby + block_size);
                    }
                    ctx.stroke();
                    ctx.restore();
                }
                ctx.strokeStyle = "rgba(0,0,0,0.8)";
                ctx.lineWidth = 1; ctx.strokeRect(bx, by, block_size, block_size);
            } else if (block.type === "inherited_texture") {
                // --- INHERITED BACKWALL RENDERING ---
                const parentType = block.inheritedFrom?.blockType || "stone";
                const parentColor = block.inheritedFrom?.blockColor || "#444";
                
                ctx.save();
                // Clip to block bounds
                ctx.beginPath();
                ctx.rect(fbx, fby, block_size, block_size);
                ctx.clip();

                // Base background color (LIGHTER version of parent per request)
                ctx.fillStyle = adjustBrightness(parentColor, 0.4);
                ctx.fillRect(fbx, fby, block_size, block_size);

                if (parentType === "wood" || parentType === "plank" || parentType === "door") {
                    // Inherit exact Wood Grain / Plank Pattern
                    ctx.strokeStyle = "rgba(255,255,255,0.2)";
                    ctx.lineWidth = 2;
                    for(let i = 4; i < block_size; i += 6) {
                        ctx.beginPath();
                        ctx.moveTo(fbx + i, fby);
                        ctx.lineTo(fbx + i, fby + block_size);
                        ctx.stroke();
                    }
                } else if (parentType === "brick" || parentType === "brick_wall" || parentType === "brick_backwall") {
                    // Inherit exact Brick Pattern
                    ctx.fillStyle = "rgba(255,255,255,0.15)";
                    const bH = block_size / 4;
                    const bW = block_size / 2;
                    for(let r = 0; r < 4; r++) {
                        let off = (r % 2 === 0) ? 0 : bW / 2;
                        ctx.fillRect(fbx, fby + r * bH, block_size, 1); // Mortar line
                        ctx.fillRect(fbx + off, fby + r * bH, 1, bH);   // Vertical line
                    }
                } else if (parentType === "stone") {
                    // Inherit exact Stone details
                    ctx.strokeStyle = "rgba(255,255,255,0.1)";
                    ctx.strokeRect(fbx + 4, fby + 4, block_size - 8, block_size - 8);
                    ctx.beginPath();
                    ctx.moveTo(fbx + 2, fby + 2); ctx.lineTo(fbx + 8, fby + 10);
                    ctx.stroke();
                } else if (parentType === "window") {
                    // Inherit Window Glass logic
                    ctx.strokeStyle = "rgba(255,255,255,0.3)";
                    ctx.lineWidth = 1;
                    ctx.beginPath();
                    ctx.moveTo(fbx + block_size/2, fby); ctx.lineTo(fbx + block_size/2, fby + block_size);
                    ctx.moveTo(fbx, fby + block_size/2); ctx.lineTo(fbx + block_size, fby + block_size/2);
                    ctx.stroke();
                } else if (parentType === "cash") {
                    // Inherit Terrain speckle
                    ctx.fillStyle = "rgba(255,255,255,0.1)";
                    for(let i=0; i<3; i++) {
                        ctx.fillRect(fbx + (i*8)%block_size, fby + (i*12)%block_size, 3, 3);
                    }
                } else {
                    // Generic Stone/Solid pattern (Bevel/Noise)
                    ctx.strokeStyle = "rgba(255,255,255,0.05)";
                    ctx.strokeRect(fbx + 2, fby + 2, block_size - 4, block_size - 4);
                }

                // Depth Overlay: Add a subtle darkening towards the edges to emphasize the "hole" effect
                const depthGrad = ctx.createRadialGradient(midX, midY, 0, midX, midY, block_size);
                depthGrad.addColorStop(0, "rgba(255,255,255,0.1)");
                depthGrad.addColorStop(0.8, "rgba(0,0,0,0)");
                depthGrad.addColorStop(1, "rgba(0,0,0,0.2)");
                ctx.fillStyle = depthGrad;
                ctx.fillRect(fbx, fby, block_size, block_size);
                
                // Subtle shadow overlay for depth
                const grad = ctx.createLinearGradient(fbx, fby, fbx, fby + block_size);
                grad.addColorStop(0, "rgba(0,0,0,0.1)");
                grad.addColorStop(1, "rgba(0,0,0,0.3)");
                ctx.fillStyle = grad;
                ctx.fillRect(fbx, fby, block_size, block_size);
                ctx.restore();
            } else {
                depthGrad.addColorStop(0, "#f0f0f0");
                depthGrad.addColorStop(0.3, block.color);
                depthGrad.addColorStop(0.7, block.color);
                depthGrad.addColorStop(1, "#000000");
                ctx.fillStyle = depthGrad;
                ctx.fillRect(fbx, fby, block_size, block_size);
                ctx.strokeStyle = "rgba(255,255,255,0.15)";
                ctx.lineWidth = 1;
                ctx.strokeRect(fbx + block_size * 0.025, fby + block_size * 0.025, block_size * 0.95, block_size * 0.95);
                if (block.type === "diamond" && diamond_sprite.complete) {
                    const sparkle = Math.sin(Date.now() / 150) * 0.3;
                    ctx.globalAlpha = (0.7 + sparkle) * block.opacity;
                    ctx.shadowColor = "#00ffff"; ctx.shadowBlur = 15;
                    ctx.drawImage(diamond_sprite, fbx + block_size * 0.2, fby + block_size * 0.2, block_size * 0.6, block_size * 0.6);
                    ctx.shadowBlur = 0;
                }
                if (block.type === "tycoon" && tycoon_sprite.complete) {
                    ctx.globalAlpha = (0.9 + Math.sin(Date.now() / 180) * 0.1) * block.opacity;
                    ctx.save();
                    ctx.translate(midX, midY);
                    ctx.rotate(Date.now() / 1000);
                    ctx.strokeStyle = "#ffd700"; ctx.lineWidth = 2;
                    ctx.strokeRect(-block_size*0.4, -block_size*0.4, block_size*0.8, block_size*0.8);
                    ctx.restore();
                    ctx.drawImage(tycoon_sprite, fbx + block_size * 0.2, fby + block_size * 0.2, block_size * 0.6, block_size * 0.6);
                }
                if (block.type === "heal") {
                    ctx.globalAlpha = (0.8 + Math.sin(Date.now() / 150) * 0.2) * block.opacity;
                    ctx.font = "20px Arial";
                    ctx.textAlign = "center";
                    ctx.textBaseline = "middle";
                    ctx.fillText("❤️", midX, midY);
                }
                if (block.type === "void") {
                    const rot = Date.now() / 800;
                    // Accretion Disk
                    const aGrad = ctx.createRadialGradient(midX, midY, block_size*0.4, midX, midY, block_size*1.2);
                    aGrad.addColorStop(0, "#ffffff"); aGrad.addColorStop(0.2, "#ffaa00"); aGrad.addColorStop(0.5, "#ff4400"); aGrad.addColorStop(1, "transparent");
                    ctx.save(); ctx.translate(midX, midY); ctx.rotate(rot);
                    ctx.fillStyle = aGrad; ctx.scale(1, 0.35);
                    ctx.beginPath(); ctx.arc(0, 0, block_size * 1.2, 0, Math.PI*2); ctx.fill();
                    ctx.restore();
                    // Photon Ring
                    ctx.strokeStyle = "#fff"; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(midX, midY, block_size*0.45, 0, Math.PI*2); ctx.stroke();
                    // Event Horizon
                    ctx.fillStyle = "#000"; ctx.beginPath(); ctx.arc(midX, midY, block_size*0.4, 0, Math.PI*2); ctx.fill();
                }
                if (block.type === "whitehole") {
                    const rot = Date.now() / 500;
                    const wGrad = ctx.createRadialGradient(midX, midY, 0, midX, midY, block_size);
                    wGrad.addColorStop(0, "#fff"); wGrad.addColorStop(0.4, "#00ffff"); wGrad.addColorStop(1, "transparent");
                    ctx.fillStyle = wGrad; ctx.beginPath(); ctx.arc(midX, midY, block_size, 0, Math.PI*2); ctx.fill();
                    // Spinning light expulsion rays
                    ctx.save(); ctx.translate(midX, midY); ctx.rotate(rot);
                    ctx.strokeStyle = "rgba(255,255,255,0.8)"; ctx.lineWidth = 2;
                    for(let i=0; i<12; i++) {
                        ctx.rotate(Math.PI/6);
                        ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(0, block_size * (1 + Math.sin(Date.now()/200)*0.2)); ctx.stroke();
                    }
                    ctx.restore();
                    ctx.fillStyle = "#fff"; ctx.beginPath(); ctx.arc(midX, midY, block_size*0.3, 0, Math.PI*2); ctx.fill();
                }
                if (block.type === "torch") {
                    // Always render a background (dark stone color)
                    ctx.fillStyle = "#2a2a2a";
                    ctx.fillRect(fbx, fby, block_size, block_size);
                    
                    // Check for brick background behind torch (inside house) - override default
                    const backWall = blocks_storage.some(b => b.gx === block.gx && b.gy === block.gy && b.type === "brick_backwall" && !deadBlocks.has(b.id));
                    if (backWall || block.has_backwall) {
                        // Render brick background for indoor torch
                        ctx.fillStyle = "#8b3a3a";
                        ctx.fillRect(fbx, fby, block_size, block_size);
                        ctx.strokeStyle = "rgba(0,0,0,0.3)";
                        ctx.lineWidth = 1;
                        ctx.strokeRect(fbx + 2, fby + 2, block_size - 4, block_size - 4);
                    }
                    
                    const time = Date.now() / 400;
                    // Handle (torch pole) - bright yellow for visibility
                    ctx.fillStyle = "#c0a000";
                    ctx.fillRect(fbx + block_size * 0.4, fby + block_size * 0.4, block_size * 0.2, block_size * 0.5);
                    // Handle outline for contrast
                    ctx.strokeStyle = "#8b6914";
                    ctx.lineWidth = 1;
                    ctx.strokeRect(fbx + block_size * 0.4, fby + block_size * 0.4, block_size * 0.2, block_size * 0.5);
                    // Top glow - bright and animated
                    const flameSize = 6 + Math.sin(time) * 2;
                    const grad = ctx.createRadialGradient(midX, fby + block_size * 0.3, 0, midX, fby + block_size * 0.3, flameSize * 2.5);
                    grad.addColorStop(0, "#ffff00"); grad.addColorStop(0.4, "#ff8800"); grad.addColorStop(1, "transparent");
                    ctx.fillStyle = grad;
                    ctx.beginPath(); ctx.arc(midX, fby + block_size * 0.3, flameSize, 0, Math.PI * 2); ctx.fill();
                    // Small bright flame tip
                    ctx.fillStyle = "#ffff00";
                    ctx.beginPath(); ctx.arc(midX, fby + block_size * 0.25, 2, 0, Math.PI * 2); ctx.fill();
                }
                if (block.type === "campfire") {
                    ctx.fillStyle = "#2a2a2a";
                    ctx.fillRect(fbx, fby, block_size, block_size);
                    const time = Date.now() / 200;
                    // Logs (X pattern)
                    ctx.strokeStyle = "#4a2511"; ctx.lineWidth = 6; ctx.lineCap = "round";
                    ctx.beginPath(); 
                    ctx.moveTo(fbx + 5, fby + block_size - 5); ctx.lineTo(fbx + block_size - 5, fby + block_size - 12);
                    ctx.moveTo(fbx + 5, fby + block_size - 12); ctx.lineTo(fbx + block_size - 5, fby + block_size - 5);
                    ctx.stroke();
                    
                    // Central Fire Layers
                    const layers = [
                        { c: "#ff0000", r: 12, off: 0 },
                        { c: "#ffaa00", r: 8, off: 5 },
                        { c: "#ffff00", r: 4, off: 10 }
                    ];
                    layers.forEach(l => {
                        const flicker = Math.sin(time + l.off) * 4;
                        const fx = midX;
                        const fy = fby + block_size * 0.6 + flicker;
                        const fGrad = ctx.createRadialGradient(fx, fy, 0, fx, fy, l.r + 5);
                        fGrad.addColorStop(0, l.c); fGrad.addColorStop(1, "transparent");
                        ctx.fillStyle = fGrad;
                        ctx.beginPath(); ctx.arc(fx, fy, l.r + flicker/2, 0, Math.PI * 2); ctx.fill();
                    });
                }
                if (block.type === "chair") {
                    ctx.fillStyle = "#a0522d";
                    // Backrest
                    ctx.fillRect(fbx + block_size*0.2, fby + block_size*0.2, block_size*0.1, block_size*0.6);
                    // Seat
                    ctx.fillRect(fbx + block_size*0.2, fby + block_size*0.6, block_size*0.6, block_size*0.1);
                    // Legs
                    ctx.fillRect(fbx + block_size*0.3, fby + block_size*0.7, block_size*0.1, block_size*0.2);
                    ctx.fillRect(fbx + block_size*0.7, fby + block_size*0.7, block_size*0.1, block_size*0.2);
                    
                    ctx.strokeStyle = "#5d2906"; ctx.lineWidth = 1;
                    ctx.strokeRect(fbx + block_size*0.2, fby + block_size*0.6, block_size*0.6, block_size*0.1);
                }
                if (block.type === "table") {
                    ctx.fillStyle = "#8b4513";
                    // Surface
                    ctx.fillRect(fbx + block_size*0.1, fby + block_size*0.4, block_size*0.8, block_size*0.15);
                    // Left Leg
                    ctx.fillRect(fbx + block_size*0.2, fby + block_size*0.55, block_size*0.1, block_size*0.35);
                    // Right Leg
                    ctx.fillRect(fbx + block_size*0.7, fby + block_size*0.55, block_size*0.1, block_size*0.35);
                    
                    // Surface texture
                    ctx.strokeStyle = "rgba(0,0,0,0.2)"; ctx.lineWidth = 1;
                    ctx.strokeRect(fbx + block_size*0.1, fby + block_size*0.4, block_size*0.8, block_size*0.15);
                }
                if (block.type === "spawn_portal") {
                    const portalGrad = ctx.createRadialGradient(midX, midY, 0, midX, midY, block_size / 2);
                    portalGrad.addColorStop(0, "#ffffff");
                    portalGrad.addColorStop(0.3, "#ffff00");
                    portalGrad.addColorStop(0.6, "#aa8800");
                    portalGrad.addColorStop(1, "#000000");
                    ctx.fillStyle = portalGrad;
                    ctx.fillRect(fbx, fby, block_size, block_size);
                    ctx.strokeStyle = "#ffff00";
                    ctx.lineWidth = 3;
                    ctx.strokeRect(fbx, fby, block_size, block_size);
                    
                    // Yellow Swirling Effect
                    ctx.strokeStyle = "rgba(255,255,0,0.8)";
                    ctx.lineWidth = 4;
                    const time = Date.now() / 200;
                    for (let i = 0; i < 5; i++) {
                        const angle = time + i * Math.PI * 2 / 5;
                        const r = Math.round(block_size * (0.2 + 0.1 * Math.sin(time + i)));
                        ctx.beginPath(); 
                        ctx.arc(Math.round(midX + Math.cos(angle) * r), Math.round(midY + Math.sin(angle) * r), Math.round(block_size * 0.08), 0, Math.PI * 2);
                        ctx.stroke();
                    }
                    ctx.strokeStyle = "rgba(170,136,0,0.6)";
                    ctx.lineWidth = 2;
                    ctx.beginPath(); ctx.arc(midX, midY, block_size * 0.15, 0, Math.PI * 2); ctx.stroke();
                    ctx.beginPath(); ctx.arc(midX, midY, block_size * 0.25, 0, Math.PI * 2); ctx.stroke();
                    
                    ctx.fillStyle = "#fff";
                    ctx.font = "bold 8px monospace";
                    ctx.textAlign = "center";
                    ctx.fillText("SPAWN", midX, fby + block_size + 8);
                }
                if (block.type === "orb") {
                    const orbRadius = Math.max(10, Math.round(block_size * 0.3));
                    const orbGrad = ctx.createRadialGradient(midX, midY - orbRadius * 0.3, orbRadius * 0.1, midX, midY, orbRadius);
                    orbGrad.addColorStop(0, "#ffffff");
                    orbGrad.addColorStop(0.5, "#00ffff");
                    orbGrad.addColorStop(1, "#0080ff");
                    ctx.fillStyle = orbGrad;
                    ctx.beginPath(); ctx.arc(midX, midY, orbRadius, 0, Math.PI * 2); ctx.fill();
                    ctx.strokeStyle = "rgba(0,255,255,0.8)"; ctx.lineWidth = 2; ctx.stroke();
                    ctx.globalAlpha = 0.6 * block.opacity;
                    ctx.strokeStyle = "rgba(255,255,255,0.5)"; ctx.lineWidth = 1;
                    ctx.beginPath(); ctx.arc(midX, midY, orbRadius * 1.2, 0, Math.PI * 2); ctx.stroke();
                }
                ctx.restore();
            }
            ctx.restore();
                    }
                }
            }
        }

        // Night Mode Lighting Engine
        if (settings.darkWorld) {
            if (!window.offscreenMask) window.offscreenMask = document.createElement('canvas');
            // Only resize if necessary (resizing every frame causes crashes/memory leaks)
            if (window.offscreenMask.width !== c.width || window.offscreenMask.height !== c.height) {
                window.offscreenMask.width = c.width;
                window.offscreenMask.height = c.height;
            }
            
            const mctx = window.offscreenMask.getContext('2d');
            
            mctx.fillStyle = 'rgba(0, 0, 0, 0.96)';
            mctx.fillRect(0, 0, c.width, c.height);
            
            mctx.globalCompositeOperation = 'destination-out';
            
            // --- PERFORMANCE OPTIMIZATION: Spatial pre-filtering for shadow engine ---
            // Pre-calculate which solid blocks are near the viewport to avoid O(N) loops in the shadow caster // Removed blur filter
            const lightMarginBlocks = 12; 
            const nearbyForShadows = getBlocksNear(x_pos, y_pos, lightMarginBlocks);
            const shadowCasters = nearbyForShadows.filter(b => 
                !deadBlocks.has(b.id) && b.is_solid
            );

            const drawLight = (lx, ly, lRadius = 160) => {
                const rx = Math.round(lx), ry = Math.round(ly);
                const grad = mctx.createRadialGradient(rx, ry, 0, rx, ry, Math.round(lRadius));
                grad.addColorStop(0, 'rgba(255, 255, 255, 1)');
                grad.addColorStop(0.3, 'rgba(255, 255, 255, 0.8)');
                grad.addColorStop(0.6, 'rgba(255, 255, 255, 0.3)');
                grad.addColorStop(1, 'rgba(255, 255, 255, 0)');
                mctx.fillStyle = grad;
                mctx.beginPath(); mctx.arc(rx, ry, Math.round(lRadius), 0, Math.PI * 2); mctx.fill();
                
                // Ambient scattering pass
                const ambGrad = mctx.createRadialGradient(rx, ry, 0, rx, ry, Math.round(lRadius * 1.8));
                ambGrad.addColorStop(0, 'rgba(255, 255, 255, 0.2)');
                ambGrad.addColorStop(1, 'transparent');
                mctx.fillStyle = ambGrad;
                mctx.beginPath(); mctx.arc(rx, ry, Math.round(lRadius * 1.8), 0, Math.PI * 2); mctx.fill();
            };

            const drawShadows = (lx, ly, lRadius) => {
                mctx.save();
                // Use source-over to draw darkness back into the 'holes' cut by the lights
                mctx.globalCompositeOperation = 'source-over';
                mctx.fillStyle = 'rgba(0, 0, 0, 0.96)'; // Match the mask's base darkness // Removed blur filter

                // Optimized: Only iterate through pre-filtered nearby solid blocks
                shadowCasters.forEach(b => {
                    
                    const bx = b.x + block_size/2 - cameraX;
                    const by = b.y + block_size/2 - cameraY;
                    const dist = Math.hypot(lx - bx, ly - by);
                    
                    // Only process blocks within the light's effective range
                    if (dist > lRadius * 1.8 || dist < 5) return;

                    const hw = block_size / 2;
                    const corners = [
                        {x: bx - hw, y: by - hw}, {x: bx + hw, y: by - hw},
                        {x: bx + hw, y: by + hw}, {x: bx - hw, y: by + hw}
                    ];

                    // Identify the extremal corners to form the shadow volume boundaries
                    let p1, p2;
                    let maxAngle = -1;
                    for (let i = 0; i < 4; i++) {
                        for (let j = 0; j < 4; j++) {
                            if (i === j) continue;
                            let a1 = Math.atan2(corners[i].y - ly, corners[i].x - lx);
                            let a2 = Math.atan2(corners[j].y - ly, corners[j].x - lx);
                            let diff = a1 - a2;
                            while (diff < -Math.PI) diff += Math.PI * 2;
                            while (diff > Math.PI) diff -= Math.PI * 2;
                            if (Math.abs(diff) > maxAngle) {
                                maxAngle = Math.abs(diff);
                                p1 = corners[i]; p2 = corners[j];
                            }
                        }
                    }

                    const shadowLen = lRadius * 3;
                    const a1 = Math.atan2(p1.y - ly, p1.x - lx);
                    const a2 = Math.atan2(p2.y - ly, p2.x - lx);

                    // Draw the projected shadow polygon
                    mctx.beginPath();
                    mctx.moveTo(p1.x, p1.y);
                    mctx.lineTo(p2.x, p2.y);
                    mctx.lineTo(p2.x + Math.cos(a2) * shadowLen, p2.y + Math.sin(a2) * shadowLen);
                    mctx.lineTo(p1.x + Math.cos(a1) * shadowLen, p1.y + Math.sin(a1) * shadowLen);
                    mctx.fill();
                });
                mctx.restore();
            };

            // Local player light
            drawLight(x_pos - cameraX, y_pos - cameraY);
            // Remote players light
            Object.values(remotePlayers).forEach(p => {
                if (p.renderX !== undefined) drawLight(p.renderX - cameraX, p.renderY - cameraY);
            });
            
            // Add holes for portals in the mask
            blocks_storage.forEach(b => {
                if (!deadBlocks.has(b.id) && (b.type === "portal" || b.type === "spawn_portal")) {
                    drawLight(b.x + block_size/2 - cameraX, b.y + block_size/2 - cameraY, 80);
                } else if (b.type === "torch") {
                    const flicker = Math.sin(Date.now()/150) * 10;
                    const r = 140 + flicker;
                    const lx = b.x + block_size/2 - cameraX, ly = b.y + block_size/2 - cameraY;
                    drawLight(lx, ly, r); drawShadows(lx, ly, r);
                } else if (b.type === "campfire") {
                    const flicker = Math.sin(Date.now()/100) * 15;
                    const r = 240 + flicker;
                    const lx = b.x + block_size/2 - cameraX, ly = b.y + block_size/2 - cameraY;
                    drawLight(lx, ly, r); drawShadows(lx, ly, r);
                }
            });

            // Projectile & Explosion lights
            if (window.projectiles) window.projectiles.forEach(p => drawLight(p.x - cameraX, p.y - cameraY, 40));

            ctx.drawImage(window.offscreenMask, 0, 0);

            // Colored lighting glow pass (Screen blend)
            ctx.save();
            ctx.globalCompositeOperation = 'screen';
            blocks_storage.forEach(b => {
                if (!deadBlocks.has(b.id)) {
                    const lx = Math.round(b.x + block_size/2 - cameraX);
                    const ly = Math.round(b.y + block_size/2 - cameraY);
                    if (b.type === "portal") {
                        const g = ctx.createRadialGradient(lx, ly, 0, lx, ly, 80);
                        g.addColorStop(0, "rgba(255, 0, 255, 0.4)");
                        g.addColorStop(1, "transparent");
                        ctx.fillStyle = g;
                        ctx.beginPath(); ctx.arc(lx, ly, 80, 0, Math.PI*2); ctx.fill();
                    } else if (b.type === "spawn_portal") {
                        const g = ctx.createRadialGradient(lx, ly, 0, lx, ly, 90);
                        g.addColorStop(0, "rgba(255, 255, 0, 0.4)");
                        g.addColorStop(1, "transparent");
                        ctx.fillStyle = g;
                        ctx.beginPath(); ctx.arc(lx, ly, 90, 0, Math.PI*2); ctx.fill();
                    } else if (b.type === "torch") {
                        const flicker = Math.sin(Date.now()/150) * 0.1;
                        const g = ctx.createRadialGradient(lx, ly, 0, lx, ly, 160);
                        g.addColorStop(0, `rgba(255, 140, 0, ${0.5 + flicker})`);
                        g.addColorStop(0.5, `rgba(255, 80, 0, ${0.2 + flicker})`);
                        g.addColorStop(1, "transparent");
                        ctx.fillStyle = g; ctx.beginPath(); ctx.arc(lx, ly, 160, 0, Math.PI*2); ctx.fill();
                        
                        ctx.strokeStyle = `rgba(255, 200, 50, ${0.1 + flicker})`; ctx.lineWidth = 1;
                        for(let i=0; i<8; i++) {
                            const r = (Date.now()/500 + i * Math.PI/4) % (Math.PI*2);
                            ctx.beginPath(); ctx.moveTo(lx, ly); ctx.lineTo(lx + Math.cos(r)*140, ly + Math.sin(r)*140); ctx.stroke();
                        }
                    } else if (b.type === "campfire") {
                        const flicker = Math.sin(Date.now()/100) * 0.15;
                        const g = ctx.createRadialGradient(lx, ly, 0, lx, ly, 250);
                        g.addColorStop(0, `rgba(255, 100, 0, ${0.6 + flicker})`);
                        g.addColorStop(0.4, `rgba(255, 50, 0, ${0.3 + flicker})`);
                        g.addColorStop(1, "transparent");
                        ctx.fillStyle = g; ctx.beginPath(); ctx.arc(lx, ly, 250, 0, Math.PI*2); ctx.fill();
                        
                        ctx.strokeStyle = `rgba(255, 150, 0, ${0.15 + flicker})`; ctx.lineWidth = 2;
                        for(let i=0; i<12; i++) {
                            const r = (Date.now()/300 + i * Math.PI/6) % (Math.PI*2);
                            ctx.beginPath(); ctx.moveTo(lx, ly); ctx.lineTo(lx + Math.cos(r)*220, ly + Math.sin(r)*220); ctx.stroke();
                        }
                    }
                }
            });
            ctx.restore();
        }

        // Draw health hearts UI (after blocks so they're always visible)
        ctx.save();
        const isFlashing = window.heartFlashTime && (Date.now() - window.heartFlashTime < 300);
        ctx.fillStyle = isFlashing ? "#ff4444" : "#ff0000";
        ctx.font = "16px Arial";
        const health = window.playerHealth || settings.maxHealth;
        const totalHearts = settings.maxHealth;
        const heartSpacing = 18;
        const rightMargin = 20;
        const heartsWidth = totalHearts * heartSpacing;
        const startX = c.width - heartsWidth - rightMargin;
        
        for (let i = 0; i < totalHearts; i++) {
            ctx.fillText(i < health ? "❤️" : "🖤", startX + i * heartSpacing, 22);
        }
        
        // Draw shield UI below hearts
        ctx.save();
        ctx.font = "16px Arial";
        const shieldCount = window.playerShield || 0;
        for (let i = 0; i < 5; i++) {
            ctx.fillText(i < shieldCount ? "🛡️" : "⚪", startX + i * heartSpacing, 40);
        }
        ctx.restore();

        // Draw projectiles (Combine local and remote for visibility)
        const allProjectiles = [...(window.projectiles || []), ...(window.remoteProjectiles || [])];
        if (allProjectiles.length > 0) {
            allProjectiles.forEach(p => {
                // Don't move continuous lasers - position is updated in shootLaser()
                if (!(p.type === "laser" && window.activeLaser === p) && !p.isRemote) {
                    p.x += p.vx;
                    p.y += p.vy;
                }
                
                if (!p.isRemote) p.life--;
                if (p.life <= 0) return;

                // Check collision with blocks
                if (!p.isRemote) {
                if (p.type === "laser") {
                    const maxBeamLength = 300 + (p.power || 1) * 100;
                    const beamDirX = p.vx / 15;
                    const beamDirY = p.vy / 15;
                    let currentBeamLength = maxBeamLength;
                    
                    // Phase 1: Determine beam length based on solid/bomb impact
                    for (let b of blocks_storage) {
                        if (deadBlocks.has(b.id)) continue;
                        if (!b.is_solid && b.type !== "bomb") continue;
                        
                        const blockCenterX = b.x + block_size / 2;
                        const blockCenterY = b.y + block_size / 2;
                        let t = (blockCenterX - p.originX) * beamDirX + (blockCenterY - p.originY) * beamDirY;
                        if (t < 0 || t > currentBeamLength) continue;

                        const closestX = p.originX + beamDirX * t;
                        const closestY = p.originY + beamDirY * t;
                        if (Math.hypot(blockCenterX - closestX, blockCenterY - closestY) < 25) currentBeamLength = t;
                    }
                    p.currentLength = currentBeamLength;
                    
                    // DEACTIVATED: Laser no longer breaks blocks automatically
                    
                    // Check collision with remote players (with power scaling)
                    for (let pid in remotePlayers) {
                        const player = remotePlayers[pid];
                        if (!player || !player.x || !player.y) continue;
                        const playerCenterX = player.x;
                        const playerCenterY = player.y;
                        
                        let t = Math.max(0, Math.min(currentBeamLength, 
                            (playerCenterX - p.originX) * beamDirX + (playerCenterY - p.originY) * beamDirY
                        ));
                        
                        const closestX = p.originX + beamDirX * t;
                        const closestY = p.originY + beamDirY * t;
                        
                        const distX = playerCenterX - closestX;
                        const distY = playerCenterY - closestY;
                        const distance = Math.sqrt(distX * distX + distY * distY);
                        
                        if (distance < 30 && Date.now() - window.lastDamageTime > 100) {
                            const laserDamage = Math.ceil(p.power || 1);
                            socket.emit("damagePlayer", { targetId: pid, damage: laserDamage });
                            window.lastDamageTime = Date.now();
                        }
                    }
                } else if (p.type === "grenade") {
                    // Grenade movement: slow down
                    p.vx *= 0.98; p.vy *= 0.98;
                    // Explosion on life end or impact
                    let impact = false;
                    for(let b of blocks_storage) {
                        if (!deadBlocks.has(b.id) && b.is_solid && Math.hypot(p.x - (b.x + block_size/2), p.y - (b.y + block_size/2)) < block_size * 0.8) {
                            impact = true; break;
                        }
                    }
                    if (p.life === 1 || impact) {
                        p.life = 0;
                        triggerExplosion(p.x, p.y, 80);
                        return;
                    }
                } else {
                    // For peashooter: simple point collision
                    for (let b of blocks_storage) {
                        if (deadBlocks.has(b.id)) continue;
                        if (p.x >= b.x && p.x < b.x + block_size && p.y >= b.y && p.y < b.y + block_size) {
                            p.life = 0; // Impact stops the projectile but does not break the block
                            break;
                        }
                    }
                    
                    // Check collision with remote players
                    for (let pid in remotePlayers) {
                        const player = remotePlayers[pid];
                        if (!player || !player.x || !player.y) continue;
                        const distX = p.x - player.x;
                        const distY = p.y - player.y;
                        const distance = Math.sqrt(distX * distX + distY * distY);
                        
                        if (distance < 30 && Date.now() - window.lastDamageTime > 100) {
                            socket.emit("damagePlayer", { targetId: pid, damage: 1 });
                            p.life = 0;
                            window.lastDamageTime = Date.now();
                            break;
                        }
                    }
                }

                if (p.life <= 0) return;
                const px = p.x - cameraX;
                const py = p.y - cameraY;
                
                if (p.type === "laser") {
                    // Draw using calculated truncated length
                    const beamLength = p.currentLength || 0;
                    const originX = (p.originX || p.x) - cameraX;
                    const originY = (p.originY || p.y) - cameraY;
                    const endX = originX + p.vx * beamLength / 15;
                    const endY = originY + p.vy * beamLength / 15;
                    
                    ctx.strokeStyle = "#ff0000";
                    ctx.lineWidth = 4 + (p.power || 1) * 2;
                    ctx.lineCap = "round";
                    ctx.lineJoin = "round";
                    ctx.globalAlpha = 0.85;
                    ctx.beginPath();
                    ctx.moveTo(originX, originY);
                    ctx.lineTo(endX, endY);
                    ctx.stroke();
                    
                    // Add glow effect
                    ctx.strokeStyle = "rgba(255,100,100,0.5)";
                    ctx.lineWidth = 8 + (p.power || 1) * 3;
                    ctx.beginPath();
                    ctx.moveTo(originX, originY);
                    ctx.lineTo(endX, endY);
                    ctx.stroke();
                    ctx.globalAlpha = 1;
                } else if (p.type === "grenade") {
                    ctx.fillStyle = "#444";
                    ctx.beginPath(); ctx.arc(px, py, 6, 0, Math.PI * 2); ctx.fill();
                    ctx.strokeStyle = Math.sin(Date.now()/50) > 0 ? "#f00" : "#000";
                    ctx.lineWidth = 2; ctx.stroke();
                } else {
                    // Draw peashooter as green circle
                    ctx.fillStyle = "#00ff00";
                    ctx.beginPath();
                    ctx.arc(px, py, 5, 0, Math.PI * 2);
                    ctx.fill();
                }
            }
            });
            window.projectiles = window.projectiles.filter(p => p.life > 0);
        }
        
        // Remote Projectile Culling (Prevents memory leak from phantom projectiles)
        if (window.remoteProjectiles) {
            window.remoteProjectiles.forEach(p => { if (!p.life) p.life = 100; p.life--; });
            window.remoteProjectiles = window.remoteProjectiles.filter(p => p.life > 0);
        }


        // Reset canvas state before drawing remote players (fixes night mode visibility)
        ctx.globalCompositeOperation = 'source-over';
        ctx.globalAlpha = 1;

        Object.values(remotePlayers).forEach(p => {
            if (!p.id || p.id === socket.id) return;
            if (p.renderX === undefined) { p.renderX = p.x; p.renderY = p.y; }
            p.renderX += (p.x - p.renderX) * 0.15;
            p.renderY += (p.y - p.renderY) * 0.15;
            const relX = p.renderX - cameraX;
            const relY = p.renderY - cameraY;
            const isOnScreen = relX > -radius && relX < c.width + radius && relY > -radius && relY < c.height + radius;

            if (isOnScreen) {
                // --- RENDER REMOTE HUMAN PLAYER ---
                drawHumanPlayer(p.renderX, p.renderY, p.vx || 0, p.vy || 0, 1, p.grounded || false, p.climbing || false, p.name, p.health, p.shield, false);
            } else {
                const padding = radius + 10;
                ctx.save();
                let edgeX = Math.max(padding, Math.min(c.width - padding, relX));
                let edgeY = Math.max(padding, Math.min(c.height - padding, relY));
                const dx = p.x - x_pos; 
                const dy = p.y - y_pos;
                const angle = Math.atan2(dy, dx);
                ctx.translate(edgeX, edgeY); 
                ctx.rotate(angle);
                ctx.fillStyle = "#00ffff"; 
                ctx.beginPath();
                ctx.moveTo(10, 0); ctx.lineTo(-8, -10); ctx.lineTo(-8, 10);
                ctx.closePath(); 
                ctx.fill(); 
                ctx.restore();
            }
        });

        // --- LOCAL PLAYER RENDERING ---
        if (gameActive || playerOpacity > 0) {
            drawHumanPlayer(x_pos, y_pos, moveVX, moveVY, playerOpacity, window.playerGrounded, window.isClimbing, window.playerUsername, window.playerHealth, window.playerShield, true);
        }

        // --- DEDICATED HUMAN PLAYER RENDERER ---
        function drawHumanPlayer(px, py, mvx, mvy, op, grounded, climbing, name, health, shield, isLocal) {
            ctx.save();
            if (isLocal) {
                const nearAnomaly = window.anomalyPositions.find(p => ["void"].includes(p.type) && Math.hypot(p.gx * block_size + 17.5 - x_pos, p.gy * block_size + 17.5 - y_pos) < (p.type === "void" ? 300 : 150));
                if (nearAnomaly) {
                    const distThreshold = 200;
                    const dist = Math.hypot(nearAnomaly.gx * block_size + 17.5 - x_pos, nearAnomaly.gy * block_size + 17.5 - y_pos);
                    const intensity = 1 - (dist / distThreshold);
                    ctx.filter = `blur(${intensity * 4}px) contrast(${100 + intensity*100}%)`;
                    const angle = Math.atan2((nearAnomaly.gy * block_size + 17.5) - y_pos, (nearAnomaly.gx * block_size + 17.5) - x_pos);
                    ctx.translate(x_pos - cameraX, y_pos - cameraY);
                    ctx.rotate(angle);
                    ctx.scale(1 + intensity * 1.5, 1 - intensity * 0.5);
                    ctx.translate(-(x_pos - cameraX), -(y_pos - cameraY));
                }
            }

            ctx.globalAlpha = op;
            
            const isMoving = Math.abs(mvx) > 0.5 || Math.abs(mvy) > 0.5;
            const walkPhase = (Date.now() % 600) / 300; 
            const walkAmplitude = (grounded && isMoving && !climbing) ? 4 : 0;
            
            // Realism: Vertical head-bob during stride
            const bobY = (grounded && isMoving && !climbing) ? Math.abs(Math.sin(walkPhase * Math.PI)) * 1.8 : 0;
            ctx.translate(Math.round(px - cameraX), Math.round(py - cameraY - 2.25 * radius + bobY));
            
            let facing = 1;
            if (isLocal) {
                if (Math.abs(mvx) > 0.5) window.playerFacingDir = mvx > 0 ? 1 : -1;
                facing = window.playerFacingDir || 1;
            } else {
                facing = mvx >= 0 ? 1 : -1;
            }
            
            // 3D Perspective Squash when moving
            const squash = isMoving ? 0.88 : 1.0;
            ctx.scale(facing * squash, 1);
            
            const headRadius = radius * 0.8;
            const bodyHeight = radius * 1.8;
            const bodyWidth = radius * 1.3;
            const armLength = radius * 1.2;
            const legLength = radius * 1.5;
            
            ctx.fillStyle = gameActive ? "#ffcb9a" : "#d4a574";
            ctx.beginPath(); ctx.arc(0, -radius * 0.4, headRadius, 0, Math.PI * 2); ctx.fill();
            
            ctx.fillStyle = isLocal ? "#ff6b6b" : "#4facfe";
            ctx.fillRect(-bodyWidth * 0.5, -radius * 0.05, bodyWidth, bodyHeight);
            
            let lArmX, lArmY, rArmX, rArmY;
            if (climbing) {
                const cPhase = (Date.now() % 400) / 400;
                lArmY = -bodyHeight * 0.2 + Math.sin(cPhase * Math.PI * 2) * 8;
                rArmY = -bodyHeight * 0.2 + Math.cos(cPhase * Math.PI * 2) * 8;
                lArmX = -bodyWidth * 0.4; rArmX = bodyWidth * 0.4;
            } else {
                const swing = Math.sin(walkPhase * Math.PI) * walkAmplitude;
                lArmX = !grounded ? -armLength * 0.8 : -Math.sin(swing * 0.02) * armLength * 0.7;
                lArmY = !grounded ? -armLength * 0.4 : Math.cos(swing * 0.02) * armLength * 0.7;
                rArmX = !grounded ? armLength * 0.8 : -Math.sin(-swing * 0.02) * armLength * 0.7;
                rArmY = !grounded ? -armLength * 0.4 : Math.cos(-swing * 0.02) * armLength * 0.7;
            }
            
            ctx.strokeStyle = gameActive ? "#ffcb9a" : "#d4a574";
            ctx.lineWidth = radius * 0.12; ctx.lineCap = "round";
            ctx.beginPath(); ctx.moveTo(-bodyWidth * 0.6, -radius * 0.05); ctx.lineTo(-bodyWidth * 0.6 + lArmX, lArmY); ctx.stroke();
            ctx.beginPath(); ctx.moveTo(bodyWidth * 0.6, -radius * 0.05); ctx.lineTo(bodyWidth * 0.6 + rArmX, rArmY); ctx.stroke();
            
            ctx.strokeStyle = gameActive ? "#3d3d5c" : "#2a2a2a";
            ctx.lineWidth = radius * 0.13;
            
            let lLegY, rLegY;
            if (climbing) {
                const cPhase = (Date.now() % 400) / 400;
                lLegY = bodyHeight + Math.cos(cPhase * Math.PI * 2) * 5;
                rLegY = bodyHeight + Math.sin(cPhase * Math.PI * 2) * 5;
            } else {
                const swing = Math.sin(walkPhase * Math.PI) * walkAmplitude;
                lLegY = bodyHeight - radius * 0.05 + (!grounded ? (window.playerVelY < -2 ? -legLength * 0.4 : legLength * 0.8) : (legLength - bobY));
                rLegY = bodyHeight - radius * 0.05 + (!grounded ? (window.playerVelY < -2 ? -legLength * 0.2 : legLength * 1.1) : (legLength - bobY));
            }
            ctx.beginPath(); ctx.moveTo(-bodyWidth * 0.3, bodyHeight - radius * 0.05); ctx.lineTo(-bodyWidth * 0.3, lLegY); ctx.stroke();
            ctx.beginPath(); ctx.moveTo(bodyWidth * 0.3, bodyHeight - radius * 0.05); ctx.lineTo(bodyWidth * 0.3, rLegY); ctx.stroke();
            
            ctx.fillStyle = "#ffffff";
            const eyeY = -radius * 0.55;
            const eyeShift = isMoving ? headRadius * 0.25 : 0; // Shift eyes forward to simulate head turn
            ctx.beginPath(); 
            ctx.arc(-headRadius * 0.4 + eyeShift, eyeY, headRadius * 0.15, 0, Math.PI * 2); 
            ctx.arc(headRadius * 0.4 + eyeShift, eyeY, headRadius * 0.15, 0, Math.PI * 2); 
            ctx.fill();
            ctx.fillStyle = "#2a1010";
            ctx.beginPath(); 
            ctx.arc(-headRadius * 0.4 + eyeShift, eyeY, headRadius * 0.08, 0, Math.PI * 2); 
            ctx.arc(headRadius * 0.4 + eyeShift, eyeY, headRadius * 0.08, 0, Math.PI * 2); 
            ctx.fill();
            ctx.restore();

            // Name & Health
            ctx.save();
            ctx.font = "bold 10px monospace"; ctx.textAlign = "center"; ctx.fillStyle = "white";
            ctx.fillText((name || "Guest").toUpperCase(), px - cameraX, py - cameraY - radius - 30);
            ctx.restore();
        }

        rewards_storage.forEach((r, i) => {
            ctx.save(); ctx.globalAlpha = r.opacity;
            ctx.fillStyle = r.color || (r.amount.includes("💎") ? "#00ffff" : "gold");
            ctx.font = `bold ${Math.round(14 * r.scale)}px Arial Black`; ctx.fillText(r.amount, Math.round(r.x - cameraX), Math.round(r.y - cameraY));
            ctx.restore(); r.y -= 0.6; r.opacity -= 0.02;
            if (r.opacity <= 0) rewards_storage.splice(i, 1);
        });

        // --- DRAW COMPASS (Bottom Left) ---
        ctx.save();
        const compassX = 35;
        const compassY = c.height - 35;
        ctx.translate(compassX, compassY);
        
        ctx.fillStyle = "rgba(0, 0, 0, 0.8)";
        ctx.beginPath(); ctx.arc(0, 0, 25, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = "rgba(0, 255, 255, 0.4)";
        ctx.lineWidth = 2; ctx.stroke();
        
        ctx.font = "bold 10px monospace";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        
        const drawD = (txt, dx, dy, active) => {
            const isFlashing = active && (Math.floor(Date.now() / 200) % 2 === 0);
            ctx.fillStyle = isFlashing ? "#00ff00" : "#ffffff";
            if (isFlashing) { ctx.shadowBlur = 10; ctx.shadowColor = "#00ff00"; }
            ctx.fillText(txt, dx * 16, dy * 16);
            ctx.shadowBlur = 0;
        };
        drawD("N", 0, -1, moveVY < -0.5); drawD("S", 0, 1, moveVY > 0.5);
        drawD("E", 1, 0, moveVX > 0.5); drawD("W", -1, 0, moveVX < -0.5);
        ctx.restore();

        // --- ENHANCED HOVER & GRID SYSTEM (Final Pass) ---
        ctx.save();
        
        // 1. Draw Global Grid if enabled
        if (settings.showGrid) {
            ctx.strokeStyle = "rgba(255, 255, 255, 0.15)";
            ctx.lineWidth = 1;
            let startCol = Math.floor(cameraX / block_size);
            let endCol = startCol + Math.ceil(c.width / block_size) + 1;
            let startRow = Math.floor(cameraY / block_size);
            let endRow = startRow + Math.ceil(c.height / block_size) + 1;

            for (let i = startCol; i <= endCol; i++) {
                ctx.beginPath(); ctx.moveTo(i * block_size - cameraX, 0); ctx.lineTo(i * block_size - cameraX, c.height); ctx.stroke();
            }
            for (let j = startRow; j <= endRow; j++) {
                ctx.beginPath(); ctx.moveTo(0, j * block_size - cameraY); ctx.lineTo(c.width, j * block_size - cameraY); ctx.stroke();
            }
        }

        // 2. Draw Hover Highlight Logic
        const hgx = window.mouseGridX;
        const hgy = window.mouseGridY;
        const screenX = hgx * block_size - cameraX;
        const screenY = hgy * block_size - cameraY;

        // Bounds check to ensure we only highlight within the defined world
        if (hgx >= 0 && hgx < window.worldWidth && hgy >= 0 && hgy < window.worldHeight) {
            // Check for block under cursor
            const hoverBlock = blocks_storage.find(b => b.gx === hgx && b.gy === hgy && !deadBlocks.has(b.id));

            if (window.selectedBuildBlock) {
                // CONSTRUCTION MODE: Show green placement preview
                ctx.strokeStyle = "#00ff00";
                ctx.fillStyle = "rgba(0, 255, 0, 0.2)";
                ctx.lineWidth = 2;
                ctx.strokeRect(screenX, screenY, block_size, block_size);
                ctx.fillRect(window.mouseGridX * block_size - cameraX, window.mouseGridY * block_size - cameraY, block_size, block_size);
            } else if (!window.isWorldLoading) {
                // GENERAL INTERACTION: Only show highlight/tooltip if block is accessible
                if (hoverBlock && isBlockExposed(hgx, hgy)) {
                ctx.strokeStyle = hoverBlock ? "rgba(0, 255, 255, 0.8)" : "rgba(255, 255, 255, 0.2)";
                ctx.lineWidth = hoverBlock ? 2 : 1;
                ctx.strokeRect(screenX, screenY, block_size, block_size);
                
                if (hoverBlock) {
                    ctx.fillStyle = "rgba(0, 255, 255, 0.1)"; ctx.fillRect(screenX, screenY, block_size, block_size);

                    // Render Dynamic Block Data Tooltip
                    ctx.font = "bold 9px monospace";
                    const blockName = hoverBlock.type.replace(/_/g, ' ').toUpperCase();
                    // Show health for multi-hit blocks like wood/plank
                    const healthInfo = hoverBlock.hits !== undefined ? ` [HP: ${Math.max(0, 2 - hoverBlock.hits)}/2]` : "";
                    const label = `${blockName}${healthInfo}`;
                    const textWidth = ctx.measureText(label).width;
                    
                    // Tooltip Container
                    ctx.fillStyle = "rgba(10, 10, 10, 0.9)";
                    ctx.fillRect(screenX + block_size/2 - textWidth/2 - 4, screenY - 18, textWidth + 8, 14);
                    ctx.strokeStyle = "#00ffff";
                    ctx.strokeRect(screenX + block_size/2 - textWidth/2 - 4, screenY - 18, textWidth + 8, 14);
                    
                    // Tooltip Label
                    ctx.fillStyle = "#00ffff";
                    ctx.textAlign = "center";
                    ctx.textBaseline = "middle";
                    ctx.fillText(label, screenX + block_size/2, screenY - 11);
                }
                }
            }
        }
        ctx.restore();

        // --- PLAYER COORDINATES DISPLAY ---
        ctx.save();
        ctx.fillStyle = "#ffffff";
        ctx.font = "bold 14px Arial";
        ctx.shadowColor = "#000000";
        ctx.shadowBlur = 4;
        ctx.textAlign = "left";
        ctx.textBaseline = "top";

        let displayY = 10;
        const lineHeight = 18;

        // Connection status
        const connectionStatus = socket && socket.connected ? "🟢 Connected" : "🔴 Offline";
        ctx.fillText(connectionStatus, 10, displayY);
        displayY += lineHeight;

        // Display current player coordinates
        const myName = window.playerUsername || "You";
        ctx.fillText(`${myName}: x: ${Math.round(x_pos)}, y: ${Math.round(y_pos)}`, 10, displayY);
        displayY += lineHeight;

        // --- PERFORMANCE: Removed per-player coordinate text rendering ---
        // Text rendering is expensive; only show summary stats for multiplayer
        const playerCount = Object.keys(remotePlayers).length + 1;
        if (playerCount > 1) {
            ctx.fillText(`Active Signals: ${playerCount}`, 10, displayY);
            displayY += lineHeight;
        }

        ctx.restore();

        // --- HUD RENDERING (TOP LAYER) ---
        ctx.save();
        ctx.fillStyle = isFlashing ? "#ff4444" : "#ff0000";
        ctx.font = "16px Arial";
        const curHP = window.playerHealth || settings.maxHealth;
        const maxHP = settings.maxHealth || 5;
        const spacing = 18;
        const hudX = c.width - (maxHP * spacing) - 20;
        
        for (let i = 0; i < maxHP; i++) ctx.fillText(i < curHP ? "❤️" : "🖤", hudX + i * spacing, 22);
        const shld = window.playerShield || 0;
        for (let i = 0; i < 5; i++) ctx.fillText(i < shld ? "🛡️" : "⚪", hudX + i * spacing, 40);

        // Void Warning system
        const px = Math.floor(x_pos / block_size);
        const py = Math.floor(y_pos / block_size);
        
        // --- PERFORMANCE: Optimized Singularity Search (Removed .filter.sort) ---
        let closestSing = null;
        let minSingDist = Infinity;
        for (const p of window.anomalyPositions) {
            const dx = Math.abs(p.gx - px);
            const dy = Math.abs(p.gy - py);
            const limit = p.type === "void" ? 20 : 10;
            if (dx < limit && dy < limit) {
                const d = dx * dx + dy * dy;
                if (d < minSingDist) {
                    minSingDist = d;
                    closestSing = p;
                }
            }
        }

        if (closestSing && Math.floor(Date.now() / 400) % 2 === 0) {
            const isWhite = closestSing.type === "whitehole";
            ctx.fillStyle = isWhite ? "#00ffff" : "#ff0000";
            ctx.font = "bold 16px monospace";
            ctx.textAlign = "center";
            ctx.fillText((isWhite ? "⚠️ WHITE HOLE EXPULSION ZONE ⚠️" : "⚠️ SINGULARITY DETECTED ⚠️"), c.width / 2, 50);
            
            ctx.save();
            ctx.translate(c.width / 2, 80);
            const angle = Math.atan2((closestSing.gy * block_size + block_size/2) - y_pos, (closestSing.gx * block_size + block_size/2) - x_pos);
            ctx.rotate(angle);
            ctx.beginPath();
            ctx.moveTo(15, 0);
            ctx.lineTo(-10, -10);
            ctx.lineTo(-5, 0);
            ctx.lineTo(-10, 10);
            ctx.closePath();
            ctx.fillStyle = "#ff0000";
            ctx.fill();
            ctx.restore();
        }

        // --- GLOBAL SEED DISPLAY (Always Visible) ---
        ctx.save();
        ctx.resetTransform(); // Lock to screen space
        ctx.fillStyle = "#ffffff";
        ctx.font = "bold 13px monospace";
        ctx.textAlign = "right";
        ctx.textBaseline = "bottom";
        ctx.shadowColor = "#00ffff";
        ctx.shadowBlur = 10;
        ctx.globalAlpha = 0.9;
        
        const myPlayerId = localStorage.getItem('wealthSimulatorPlayerId');
        const ownerIcon = (window.currentWorldOwner && window.currentWorldOwner === myPlayerId) ? "👑 " : "";
        const worldNameDisplay = (window.currentWorldName || "Unnamed Universe").toUpperCase();
        ctx.fillText(`${ownerIcon}${worldNameDisplay} [SEED: ${window.currentSeedDisplay}]`, c.width - 15, c.height - 15);
        ctx.restore();

        ctx.fillStyle = "rgba(0, 255, 0, 0.9)";
        ctx.font = "bold 14px monospace";
        ctx.textAlign = "center";
        ctx.fillText(`FPS: ${fps} | DEPTH: ${Math.floor(y_pos/block_size)}`, c.width / 2, 20);
        ctx.restore();
    }

    // --- 11. PHYSICS ---
    function checkSafety() {
        if (!gameActive || gameOverTriggered) return;
        const px = Math.floor(x_pos / block_size);
        const py = Math.floor(y_pos / block_size);
        let pendingModifications = [];
        window.gravityActive = false; // Reset gravity status for this frame

        const nearbyBlocks = getBlocksNear(x_pos, y_pos, 6);
        for (let i = 0; i < nearbyBlocks.length; i++) {
            const b = nearbyBlocks[i];
            if (deadBlocks.has(b.id)) continue;
            const distGx = Math.abs(b.gx - px);
            const distGy = Math.abs(b.gy - py);
            if (distGx > 6 || distGy > 6) continue;

            // --- TRAPDOOR PROXIMITY LOGIC ---
            if (b.type === "trapdoor") {
                const isNear = distGx <= 1 && distGy <= 1;
                const newState = isNear ? 'open' : 'closed';
                if (b.state !== newState) {
                    b.state = newState;
                    b.is_solid = (b.state === 'closed');
                    playTrapdoorSound();
                    if (socket && socket.connected) socket.emit("blockUpdate", { id: b.id, state: b.state, is_solid: b.is_solid });
                }
            }

            const bx_center = b.x + block_size / 2;
            const by_center = b.y + block_size / 2;
            const dist = Math.hypot(x_pos - bx_center, y_pos - by_center);



            if (b.type === "void") {
                const pullRad = 5;
                if (dist < block_size * pullRad) {
                    window.gravityActive = true;
                    if (!window.voidContactTime[b.id]) window.voidContactTime[b.id] = Date.now();
                    
                    const angleToCenter = Math.atan2(by_center - y_pos, bx_center - x_pos);
                    const force = (1 - dist / (block_size * pullRad));
                    
                    const pullMod = window.lowGrav ? 0.5 : 1.0;
                    const orbitSpeed = 0.15;
                    const spiralPull = (2.5 + (force * 5)) * pullMod;

                    // Smoother spiral accretion
                    targetX += (Math.cos(angleToCenter) * spiralPull + Math.cos(angleToCenter + Math.PI/2) * (dist * orbitSpeed)) * 0.4;
                    targetY += (Math.sin(angleToCenter) * spiralPull + Math.sin(angleToCenter + Math.PI/2) * (dist * orbitSpeed)) * 0.4;
                    
                    if (dist < radius + 8) {
                        triggerWarpEffect();
                        // Teleport to an existing white hole
                        const whiteHoles = window.anomalyPositions.filter(p => p.type === "whitehole");
                        let destX, destY;
                        
                        if (whiteHoles.length > 0) {
                            const choice = whiteHoles[Math.floor(Math.random() * whiteHoles.length)];
                            destX = choice.gx * block_size + block_size / 2;
                            destY = choice.gy * block_size + block_size / 2;
                            
                            // Expulsion: push away from center immediately
                            const expelAngle = Math.random() * Math.PI * 2;
                            destX += Math.cos(expelAngle) * block_size * 1.5;
                            destY += Math.sin(expelAngle) * block_size * 1.5;
                        } else {
                            // Fallback coordinate jump
                            destX = x_pos + (Math.random() - 0.5) * 15000;
                            destY = y_pos + (Math.random() - 0.5) * 15000;
                        }

                        x_pos = targetX = destX;
                        y_pos = targetY = destY;
                        
                        // Correct position immediately if using grid move
                        if (settings.movementMode === 'grid') {
                            targetX = Math.floor(targetX / block_size) * block_size + block_size / 2;
                            targetY = Math.floor(targetY / block_size) * block_size + block_size / 2;
                            x_pos = targetX;
                            y_pos = targetY;
                        }

                        delete window.voidContactTime[b.id];
                    }
                } else {
                    delete window.voidContactTime[b.id];
                }
            } else if (b.type === "whitehole") {
                if (dist < block_size * 3) {
                    window.gravityActive = true;
                    const pushStrength = (1 - dist / (block_size * 3)) * 15;
                    const angle = Math.atan2(y_pos - by_center, x_pos - bx_center);
                    targetX += Math.cos(angle) * pushStrength;
                    targetY += Math.sin(angle) * pushStrength;
                }
            }

            let cx = Math.max(b.x, Math.min(x_pos, b.x + (b.width || block_size))), cy = Math.max(b.y, Math.min(y_pos, b.y + (b.height || block_size)));
            if (((x_pos - cx) ** 2 + (y_pos - cy) ** 2) < radius ** 2) {
                if (b.type === "portal") {
                    // Show teleport panel
                    showTeleportPanel(); // Changed alert to showNotification
                } else if (b.type === "bomb" && !settings.godMode) {
                    if (b.type === "bomb") {
                        if (!window.playerDied) {
                            if (window.playerShield > 0) {
                                window.playerShield--;
                                if (socket && socket.connected) socket.emit("updateShield", window.playerShield);
                            } else {
                                window.playerHealth--;
                            }
                            playBombSound();
                            triggerHeartReductionFlash();
                            claimReward(b); // Remove the bomb block
                            if (window.playerHealth <= 0) gameOver("Bomb");
                        }
                    } else if (b.is_solid) {
                    }
                    break;
                }
            }
        }
    }

    function validateCreation() {
        const btn = document.getElementById('regenerate-world-btn');
        const seed = document.getElementById('new-seed-input').value;
        const pass = document.getElementById('new-world-pass-input').value;
        const needsPass = worldIsPrivate;
        const hasPass = pass.trim().length >= 1;
        if (seed.length >= 1 && (!needsPass || hasPass)) {
            btn.disabled = false;
            btn.style.background = '#ffffff';
            btn.style.color = '#000000';
            btn.style.boxShadow = '0 0 20px rgba(255,255,255,0.5)';
            btn.style.cursor = 'pointer';
        } else {
            btn.disabled = true;
            btn.style.background = '#222';
            btn.style.color = '#666';
            btn.style.cursor = 'not-allowed';
        }
    };

    function moveRequest(nx, ny) {
        if (isNaN(nx) || isNaN(ny)) return;
        let blocked = false;

        // --- FINITE BOUNDARY ENFORCEMENT ---
        nx = Math.max(radius, Math.min(nx, (window.worldWidth * block_size) - radius));
        ny = Math.max(radius, Math.min(ny, (window.worldHeight * block_size) - radius));
        
        for (let pid in remotePlayers) {
            const p = remotePlayers[pid];
            if (!p || p.x === undefined || p.y === undefined) continue;
            
            // Spawn Safety Zone (Centered on 17.5, 17.5) Radius 3 blocks (covers portal + 2 blocks margin)
            const sx = 17.5 * block_size;
            const sy = 17.5 * block_size;
            const distMe = Math.hypot(nx - sx, ny - sy);
            const distOther = Math.hypot(p.x - sx, p.y - sy);
            
            if (distMe < block_size * 3 || distOther < block_size * 3) continue; // No collision near spawn

            const distance = Math.hypot(nx - p.x, ny - p.y);
            if (distance < radius * 2) { 
                targetX = x_pos; targetY = y_pos;
                return;
            }
        }
        
        // --- DUAL-POINT BOX COLLISION ---
        // We check collision for both the feet (nx, ny) and the head (nx, ny - 2.5r)
        const checkPoints = [
            {x: nx, y: ny, rad: radius}, // Feet/Torso
            {x: nx, y: ny - 2.5 * radius, rad: radius * 0.8} // Head
        ];

        const nearbyBlocks = getBlocksNear(nx, ny, 6);
        for (let i = 0; i < nearbyBlocks.length; i++) {
            const b = nearbyBlocks[i];
            if (deadBlocks.has(b.id)) continue;
            
            for (let pt of checkPoints) {
                let cx = Math.max(b.x, Math.min(pt.x, b.x + (b.width || block_size)));
                let cy = Math.max(b.y, Math.min(pt.y, b.y + (b.height || block_size)));
                let colRad = pt.rad;
                if (b.type === "orb" && window.orbMagnet && Date.now() < window.orbMagnetEndTime) colRad = pt.rad * 3;

                if (((pt.x - cx) ** 2 + (pt.y - cy) ** 2) < colRad ** 2) {
                if (b.type === "bomb" && !settings.godMode) { 
                    if (!window.playerDied) {
                        if (window.playerShield > 0) {
                            window.playerShield--;
                            if (socket && socket.connected) socket.emit("updateShield", window.playerShield);
                        } else {
                            window.playerHealth--;
                        }
                        playBombSound();
                        triggerHeartReductionFlash();
                        claimReward(b);
                        if (window.playerHealth <= 0) gameOver("Bomb");
                    }
                    return; 
                }
                if (b.type === "portal" && gameActive) {
                    // Defer heavy DOM operations to allow interaction to finish first
                    setTimeout(() => showTeleportPanel(), 0);
                    return;
                }
                if (b.is_solid && !settings.phase) { blocked = true; break; } 
                // DEACTIVATED: Automatic looting on collision. Only manual clicking removes blocks now.
            }
        }
            if (blocked) break;
        }
        if (!blocked) { 
            targetX = nx; targetY = ny; 
            if (gameActive && socket && socket.connected) socket.emit("move", { x: targetX, y: targetY });
            return true;
        }
        return false;
    }

    function generate() {
        gameActive = true; 
        playerOpacity = 1;
        gameOverTriggered = false; // Reset game over flag for new game
        window.anomalyPositions = []; // Clear anomaly cache to prevent detection of culled or replaced blocks

        // --- PERSISTENCE FIX: DO NOT WIPE WORLD STATE ---
        // initWorld and building systems populate blocks_storage with authoritative data.
        // generate() should only prepare player state. Wiping blocks here caused buildings 
        // to revert to terrain upon re-entering the game or closing admin panels.

        // Handle respawn after bomb hit - ensure respawn inside collectible block
        if (respawnAfterBomb) {
            respawnAfterBomb = false; // Reset flag
            
            // Keep trying random positions until we find a collectible block
            let attempts = 0;
            let maxAttempts = 50; // Prevent infinite loops
            let foundCollectible = false;
            
            while (!foundCollectible && attempts < maxAttempts) {
                // Respawn at random position near current location (within 200-300 pixels)
                let respawnDistance = 200 + Math.random() * 100; // 200-300 pixel radius
                let respawnAngle = Math.random() * Math.PI * 2; // Random direction
                let originalX = x_pos;
                let originalY = y_pos;
                x_pos = originalX + Math.cos(respawnAngle) * respawnDistance;
                y_pos = originalY + Math.sin(respawnAngle) * respawnDistance;
                targetX = x_pos;
                targetY = y_pos;
                
                // Generate world and check if position contains collectible block
                updateWorld(); 
                
                let bx = Math.floor(x_pos / block_size);
                let by = Math.floor(y_pos / block_size);
                let block = blocks_storage.find(b => b.gx === bx && b.gy === by);
                
                // Anomaly spawn safety check
                let nearAnomaly = window.anomalyPositions.some(p => Math.hypot(p.gx - bx, p.gy - by) < 10);

                // Accept position if it's a collectible block and not near a singularity
                if (block && !block.is_solid && !["bomb", "void", "whitehole"].includes(block.type) && !nearAnomaly) {
                    foundCollectible = true;
                }
                attempts++;
            }
            
            // If we couldn't find a collectible block after max attempts, use fallback
            if (!foundCollectible) {
                console.log("Could not find collectible block, using fallback position");
                x_pos = window.respawnPoint.x;
                y_pos = window.respawnPoint.y;
                targetX = x_pos;
                targetY = y_pos;
                updateWorld();
            }
        } else {
            // Normal game start
            updateWorld(); 
        }
        
        // Set flag to complete world generation phase after 3 seconds to prevent
        // houses from spawning in new chunks as player explores
        if (!window.worldGenerationPhaseCompleteTimer) {
            window.worldGenerationPhaseCompleteTimer = setTimeout(() => {
                window.worldGenerationPhaseComplete = true;
                console.log("🏠 Brick house generation phase complete - no new houses will spawn");
            }, 3000);
        }
        
        // Final safety check - ensure no solid blocks or bombs at spawn
        const groundLevel = Math.floor(window.worldHeight / 2);
        let bx = Math.floor(window.respawnPoint.x / block_size);
        let by = Math.floor(window.respawnPoint.y / block_size);
        let block = blocks_storage.find(b => b.gx === bx && b.gy === by);
        if (block && (block.is_solid || ["bomb", "void", "whitehole"].includes(block.type))) {
            // Emergency fallback
            x_pos = window.respawnPoint.x;
            y_pos = window.respawnPoint.y;
            targetX = x_pos;
            targetY = y_pos;
        }
        
        if (socket && socket.connected) socket.emit("move", { x: targetX, y: targetY });
    }

    // --- 12. INPUTS (Key State Tracking) ---
    window.keysPressed = {}; // Track which keys are currently pressed
    
    document.addEventListener('keydown', (e) => {
        const key = e.key.toLowerCase();
        
        // Block game input if typing in a field
        if (document.activeElement.tagName === 'INPUT') return;

        window.keysPressed[key] = true;
        
        // Block based movement logic
        if (gameActive && !window.playerDied && settings.movementMode === 'grid') {
            const now = Date.now();
            if (now - (window.lastGridMoveTime || 0) < 250) return; // Calibrated grid velocity (250ms)
            window.lastGridMoveTime = now;

            let nx = targetX, ny = targetY;
            if (key === 'w') {
                // DISABLED: Vertical propel removed in Grid Mode.
                window.playerDirection = { x: 0, y: -1 };
                let dirX = window.keysPressed['a'] ? -1 : (window.keysPressed['d'] ? 1 : 0);
                if (dirX === 0) dirX = window.playerDirection.x > 0 ? 1 : (window.playerDirection.x < 0 ? -1 : 0);
                executeStepUp(dirX);
            }
            if (key === 's') { 
                // Only move down if NOT using invertMove to climb
                if (!window.invertMove) ny += block_size; 
                window.playerDirection = { x: 0, y: 1 }; 
            }
            if (key === 'a') { nx -= block_size; window.playerDirection = {x: -1, y: 0}; }
            if (key === 'd') { nx += block_size; window.playerDirection = {x: 1, y: 0}; }

            if (nx !== targetX || ny !== targetY) {
                moveRequest(nx, ny);
            }
        }

        // Shooting and other special keys
        if (e.code === 'Space') {
            e.preventDefault();
            if (gameActive && !window.playerDied) {
                if (window.player_weapon === 'laser') {
                    window.isFiringLaser = true;
                    shootLaser();
                } else {
                    shootWeapon();
                }
            }
        }
        
        // Weapon equipping keys
        if (key === 'p' && window.purchased_weapons.peashooter && gameActive && !window.playerDied) {
            window.player_weapon = 'peashooter';
            rewards_storage.push({ x: x_pos, y: y_pos - 40, amount: "PEASHOOTER EQUIPPED", opacity: 1, scale: 0.8, color: "#00ff00" });
        }
        if (key === 'l' && window.purchased_weapons.laser && gameActive && !window.playerDied) {
            window.player_weapon = 'laser';
            rewards_storage.push({ x: x_pos, y: y_pos - 40, amount: "LASER EQUIPPED", opacity: 1, scale: 0.8, color: "#ff0000" });
        }
        if (key === 'v' && window.purchased_weapons.vulcanMinigun && gameActive && !window.playerDied) {
            window.player_weapon = 'vulcanMinigun';
            rewards_storage.push({ x: x_pos, y: y_pos - 40, amount: "VULCAN EQUIPPED", opacity: 1, scale: 0.8, color: "#ffff00" });
        }
        if (key === 'g' && window.purchased_weapons.grenade && gameActive && !window.playerDied) {
            window.player_weapon = 'grenade';
            rewards_storage.push({ x: x_pos, y: y_pos - 40, amount: "GRENADES EQUIPPED", opacity: 1, scale: 0.8, color: "#aaaaaa" });
        }
    });
    
    document.addEventListener('keyup', (e) => {
        const key = e.key.toLowerCase();
        window.keysPressed[key] = false;
        
        if (e.code === 'Space') {
            window.isFiringLaser = false;
            if (window.player_weapon === 'laser') {
                shootLaser(); // Call to cleanup the laser
            }
        }
    });
    
    document.addEventListener('contextmenu', (e) => {
        if (document.activeElement.tagName === 'INPUT') return;
        e.preventDefault();
        if (gameActive && !window.playerDied) {
            if (window.player_weapon === 'laser') {
                window.isFiringLaser = true;
                shootLaser();
            } else {
                shootWeapon();
            }
        }
    });

    document.addEventListener('mouseup', (e) => {
        window.isFiringLaser = false;
        if (window.player_weapon === 'laser') {
            shootLaser(); // Call to cleanup the laser
        }
    });
    
    // Process continuous movement based on pressed keys
    // --- SHARED STEP-UP JUMP LOGIC ---
    // Allows players to vault over 1-block obstacles without floating
    const executeStepUp = (dirX) => {
        if (dirX === 0) return false;
        const curGx = Math.floor(x_pos / block_size);
        const curGy = Math.floor((y_pos + radius - 5) / block_size);
        const targetGx = curGx + dirX;
        
        // Detect 1-block tall obstacle in front
        const obstacle = blocks_storage.find(b => b.gx === targetGx && b.gy === curGy && b.is_solid && !deadBlocks.has(b.id));
        const clearAbove = !blocks_storage.some(b => b.gx === targetGx && b.gy === curGy - 1 && b.is_solid && !deadBlocks.has(b.id));
        
        if (obstacle && clearAbove) {
            targetY -= block_size; // Hop vertically
            targetX += dirX * 15;  // Nudge onto the block
            x_pos = targetX;
            y_pos = targetY;
            if (socket && socket.connected) socket.emit("move", { x: targetX, y: targetY });
            return true;
        }
        return false;
    };

    // --- DEFINITIVE GRAVITY & JUMP ENGINE ---
    const processMovement = () => {
        if (!gameActive || window.playerDied || settings.movementMode === 'grid') return;
        
        let moveDistance = settings.v;
        if (window.speedBoost && Date.now() < window.speedBoostEndTime) moveDistance *= 1.8;

        // --- TRIPLE-POINT GROUNDING SENSOR ---
        // Check Left, Center, and Right points of the player footprint for stability
        let grounded = false;
        window.playerGrounded = false;
        
        const checkY = targetY + radius + 2; // Reduced buffer to 2px for tighter precision
        const checkPoints = [targetX - radius + 2, targetX, targetX + radius - 2];
        const sensorBlocks = getBlocksNear(targetX, targetY + radius, 1);

        // Ladder Logic
        const onLadder = sensorBlocks.some(b => b.type === 'ladder' && !deadBlocks.has(b.id) && Math.abs(b.x + block_size/2 - targetX) < block_size/2);
        window.isClimbing = onLadder && (window.keysPressed['w'] || window.keysPressed['s']);

        if (onLadder) {
            window.playerVelY = 0;
            if (window.keysPressed['w']) window.playerVelY = -moveDistance * 0.6;
            if (window.keysPressed['s']) window.playerVelY = moveDistance * 0.6;
            grounded = true;
        }

        for (let b of sensorBlocks) {
            if (deadBlocks.has(b.id) || !b.is_solid) continue;
            for (let px of checkPoints) {
                if (px >= b.x && px < b.x + (b.width || block_size) && 
                    checkY >= b.y && checkY < b.y + (b.height || block_size)) {
                    window.playerGrounded = true;
                    break;
                }
            }
            if (window.playerGrounded) break;
        }
        grounded = window.playerGrounded;

        window.wasGroundedLastFrame = grounded;

        // 2. Horizontal Input
        let dx = 0;
        if (window.joystickMode && window.joystickData.active) {
            dx = Math.cos(window.joystickData.angle) * moveDistance * (window.joystickData.distance / 50);
            if (Math.abs(dx) > 0.1) window.playerDirection.x = dx > 0 ? 1 : -1;
        } else {
            if (window.keysPressed['a']) { dx -= moveDistance; window.playerDirection.x = -1; window.playerFacingDir = -1; }
            if (window.keysPressed['d']) { dx += moveDistance; window.playerDirection.x = 1; window.playerFacingDir = 1; }
            if (window.invertMove) dx = -dx;
        }

        // --- JUMP INPUT DEBOUNCE ---
        if (!window.keysPressed['w'] && !window.manualJumpActive) {
            window.jumpReady = true; 
        }

        const jumpIntent = (window.keysPressed['w'] || window.manualJumpActive) && window.jumpReady;
        if (jumpIntent) {
            // Always consume the trigger to prevent queued bounces
            window.manualJumpActive = false;
            if (grounded) {
                window.playerVelY = -11.0; // Clean clearance of 1-block obstacles
                window.jumpReady = false; // Input consumed until key release
                window.playerGrounded = false;
                grounded = false;
            }
        }

        // --- STABLE GRAVITY ENGINE ---
        if (!grounded) {
            // Short-hop mechanic: Cut upward momentum if jump button is released early
            if (window.playerVelY < -2 && !window.keysPressed['w'] && !window.manualJumpActive) {
                window.playerVelY *= 0.5; 
            }
            window.playerVelY += 0.65; // Gravity
            if (window.playerVelY > 14) window.playerVelY = 14; 
        } else {
            // Absolute zeroing of velocity when grounded to kill falling animations
            window.playerVelY = 0; 
        }

        // 5. Separate Axis Resolution (Fixes corner suspension)
        if (dx !== 0) moveRequest(targetX + dx, targetY);
        
        if (window.playerVelY !== 0) {
            const success = moveRequest(targetX, targetY + window.playerVelY);
            
            // --- COLLISION RESOLUTION ---
            if (!success) {
                const isHittingFloor = window.playerVelY > 0;
                if (isHittingFloor || window.playerGrounded) {
                    window.playerVelY = 0;
                    window.playerGrounded = true;
                    window.wasGroundedLastFrame = true;
                    // Refined snap logic: snap to the grid line nearest the feet
                    const gridY = Math.round((targetY + radius) / block_size);
                    targetY = (gridY * block_size) - radius;
                }
            }
        }
    };

    const clickTrackers = {};
    const setupBtn = (id, dx, dy) => {
        const b = document.getElementById(id); 
        const handler = () => {
            // --- ANTI-AUTO-CLICKER PROTOCOL ---
            const now = Date.now();
            if (!clickTrackers[id]) clickTrackers[id] = [];
            clickTrackers[id].push(now);
            
            if (clickTrackers[id].length > 12) {
                clickTrackers[id].shift();
                const first = clickTrackers[id][0];
                const last = clickTrackers[id][clickTrackers[id].length - 1];
                const avgInterval = (last - first) / (clickTrackers[id].length - 1);
                
                if (avgInterval < 48) { // Clicks occurring faster than ~20 per second // Changed alert to showNotification
                    alert("⚠️ SYSTEM ALERT: ILLEGAL INPUT FREQUENCY DETECTED.\n\nThe use of auto-clickers on manual movement controls is strictly forbidden. Rapid firing manual controls causes severe universe synchronization lag and performance issues for all players. Please traversal the multiverse at a human-compatible rate.");
                    clickTrackers[id] = []; // Clear to prevent immediate re-alerting
                    return;
                }
            }

            if (gameActive && !window.playerDied) {
                // Set firing direction to match manual movement
                if (dx < 0) window.playerDirection = { x: -1, y: 0 };
                else if (dx > 0) window.playerDirection = { x: 1, y: 0 };
                else if (dy < 0) window.playerDirection = { x: 0, y: -1 };
                else if (dy > 0) window.playerDirection = { x: 0, y: 1 };

                if (settings.movementMode === 'grid') {
                    // Move one full block in the specified direction
                    const gridX = dx !== 0 ? (dx > 0 ? block_size : -block_size) : 0;
                    const gridY = dy !== 0 ? (dy > 0 ? block_size : -block_size) : 0;
                    moveRequest(targetX + gridX, targetY + gridY);
                } else {
                    // Integrate manual "Up" control into the physics jumping engine
                    if (dy < 0) {
                        window.manualJumpActive = true;
                    } else {
                        moveRequest(targetX + dx, targetY + dy);
                    }
                }
            }
        };
        if(b) {
            b.onmousedown = handler;
            b.ontouchstart = (e) => { e.preventDefault(); handler(); };
        }
    };
    setupBtn('move-up-key', 0, -10); setupBtn('move-down-key', 0, 10);
    setupBtn('move-left-key', -10, 0); setupBtn('move-right-key', 10, 0);

    // Movement mode listeners
    const movementMenu = document.getElementById('movement-options-panel');
    if (movementMenu) movementMenu.innerHTML = `
        <h4 style="margin: 0; color: #00ffff; text-transform: uppercase; font-family: monospace;">Calibration Hub</h4>
        <p style="font-size: 9px; color: #888; margin: 0;">CHOOSE MOVEMENT PROTOCOL</p>
        <div style="display: flex; gap: 10px;">
            <button class="purchase-btn" id="free-move-btn" style="background: #444;">FREE MOVE</button>
            <button class="purchase-btn" id="grid-move-btn" style="background: #008888;">GRID MOVE</button>
        </div>
    `;

    const freeMoveBtn = document.getElementById('free-move-btn');
    const gridMoveBtn = document.getElementById('grid-move-btn');

    if (freeMoveBtn && gridMoveBtn) {
        freeMoveBtn.onclick = () => {
            if (confirm("FREE MOVEMENT PROTOCOL:\n\nFluid, unrestricted traversal across the universe. Movement is no longer constrained by cellular grid boundaries. High precision navigation active.")) {
                settings.movementMode = 'free';
                freeMoveBtn.style.background = '#008888';
                gridMoveBtn.style.background = '#444';
                radius = 16; // Increased for better visual presence
                saveGameData();
            }
        };
        gridMoveBtn.onclick = () => {
            if (confirm("GRID MOVEMENT PROTOCOL:\n\nSynchronization with the multiverse cellular structure (35px blocks). Optimal for structural alignment, building, and precision positioning.")) {
                settings.movementMode = 'grid';
                gridMoveBtn.style.background = '#008888';
                freeMoveBtn.style.background = '#444';
                radius = 14; // Increased for better visual presence
                targetX = Math.floor(targetX / block_size) * block_size + block_size / 2;
                targetY = Math.floor(targetY / block_size) * block_size + block_size / 2;
                x_pos = targetX;
                y_pos = targetY;
                saveGameData();
            }
        };
    }

    const shootBtn = document.getElementById('shoot-key');
    if (shootBtn) {
        shootBtn.onmousedown = () => {
            if (gameActive && !window.playerDied) {
                // Set firing state for laser continuous firing
                if (window.player_weapon === 'laser') {
                    window.isFiringLaser = true;
                    shootLaser();
                } else {
                    shootWeapon();
                }
            }
        };
        
        shootBtn.onmouseup = () => {
            // Stop laser firing when button released
            window.isFiringLaser = false;
            if (window.player_weapon === 'laser') {
                shootLaser(); // Call to cleanup the laser
            }
        };
        
        shootBtn.onmouseleave = () => {
            // Handle case where mouse leaves button while held
            window.isFiringLaser = false;
            if (window.player_weapon === 'laser') {
                shootLaser(); // Call to cleanup the laser
            }
        };
        
        // Support touch events for mobile
        shootBtn.ontouchstart = () => {
            if (gameActive && !window.playerDied) {
                const now = Date.now();
                if (settings.movementMode === 'grid' && now - (window.lastGridMoveTime || 0) < 250) return;
                if (settings.movementMode === 'grid') window.lastGridMoveTime = now;

                if (window.player_weapon === 'laser') {
                    window.isFiringLaser = true;
                    shootLaser();
                } else {
                    shootWeapon();
                }
            }
        };
        
        shootBtn.ontouchend = () => {
            window.isFiringLaser = false;
            if (window.player_weapon === 'laser') {
                shootLaser(); // Call to cleanup the laser
            }
        };
    }

    const grabBtn = document.getElementById("cash-grab-btn");
    if (grabBtn) {
        grabBtn.onclick = () => { 
            if (mainContainer) {
                mainContainer.style.display = "flex";
                mainContainer.style.visibility = "visible";
            }
            if (canvas_panel) {
                canvas_panel.style.display = "flex"; 
                canvas_panel.style.visibility = "visible";
            }
            
            const gameMenu = document.getElementById("game-menu-panel");
            if (gameMenu) { gameMenu.style.display = "grid"; gameMenu.style.visibility = "visible"; }
            const moveMenu = document.getElementById("movement-options-panel");
            if (moveMenu) moveMenu.style.display = "flex";

            const ctrlPanel = document.getElementById("canvas-control-panel");
            if (ctrlPanel) {
                ctrlPanel.style.display = "grid";
                ctrlPanel.style.height = "auto";
                ctrlPanel.style.minHeight = "unset";
                ctrlPanel.style.alignContent = "center";
            }

            settings.isCashGrab = true;
            settings.manualCash = 0;

            if (document.getElementById("close-admin-btn")) document.getElementById("close-admin-btn").style.display = "block";

            const hideIds = [
                'start-menu',
                'game_start_panel',
                'main-body-wrapper',
                'balance-panel',
                'number-game-panel',
                'board-wrapper',
                'board-tools-panel',
                'board-logs-panel',
                'pay-table'
            ];
            hideIds.forEach(id => {
                const el = document.getElementById(id);
                if (el) el.style.display = 'none';
            });

            const hideSelectors = ['.menu-option', '.action-btn', '.settings-btn', '.bet-option'];
            hideSelectors.forEach(selector => {
                document.querySelectorAll(selector).forEach(el => el.style.display = 'none');
            });

            // RE-SHOW GAME CRITICAL MENU OPTIONS
            const showIds = [
                'build-menu-btn',
                'configs-menu-btn',
                'game-shop-btn',
                'arsenal-btn',
                'game-chat-btn',
                'stats-btn',
                'world-menu-btn',
                'inventory-menu-btn',
                'craft-menu-btn',
                'transfer-menu-btn'
            ];
            showIds.forEach(id => {
                const el = document.getElementById(id);
                if (el) el.style.display = 'flex';
            });

            generate(); 
        };
    }

    // Persistent listener for closing admin/game panels
    const closeAdminBtn = document.getElementById("close-admin-btn");
    if (closeAdminBtn) {
        closeAdminBtn.addEventListener('click', () => {
            const ctrlPanel = document.getElementById("canvas-control-panel");
            const movePanel = document.getElementById("movement-options-panel");
            const gameMenu = document.getElementById("game-menu-panel");
            const buildPanel = document.getElementById("build-panel");
            const chatWindow = document.getElementById("game-chat-window");
            if (ctrlPanel) ctrlPanel.style.display = "none";
            if (movePanel) movePanel.style.display = "none";
            if (gameMenu) gameMenu.style.display = "none";
            if (buildPanel) buildPanel.style.display = "none";
            if (chatWindow) chatWindow.style.display = "none";
            settings.isCashGrab = false;
            settings.showGrid = false;
        });
    }

    const grantOrbsBtn = document.getElementById("grant-orbs-btn");
    if (grantOrbsBtn) {
        grantOrbsBtn.onclick = () => {
            const orbInput = document.getElementById('num-manual-orbs');
            const amount = parseInt(orbInput.value) || 0;
            if (amount > 0) {
                window.orbs_balance = (window.orbs_balance || 0) + amount;
                document.getElementById('shop-orbs-display').textContent = window.orbs_balance || 0;
                showNotification(`Granted ${amount} orbs to your balance!`, 'success', '💰');
            } else {
                alert("Please enter a positive number of orbs.");
            }
        };
    }

    const grantItemBtn = document.getElementById("grant-item-btn");
    if (grantItemBtn) {
        grantItemBtn.onclick = () => {
            const itemType = document.getElementById('grant-item-select').value;
            const quantity = parseInt(document.getElementById('grant-item-qty').value) || 0;
            const targetPlayer = document.getElementById('grant-target-player').value.trim();
            
            if (quantity <= 0) { // Changed alert to showNotification
                alert("Please enter a positive quantity.");
                return;
            }
            
            // If target player specified, send via socket
            if (targetPlayer) {
                socket.emit("grantItem", { 
                    itemType: itemType, 
                    quantity: quantity,
                    targetPlayer: targetPlayer
                }); // Changed alert to showNotification
                alert(`Attempting to grant ${quantity} ${itemType} to ${targetPlayer}...`);
            } else {
                // Grant to self
                if (itemType === 'orbs_balance') {
                    window.orbs_balance = (window.orbs_balance || 0) + quantity;
                    document.getElementById('shop-orbs-display').textContent = window.orbs_balance || 0;
                } else if (window.inventory && window.inventory.hasOwnProperty(itemType)) {
                    window.inventory[itemType] = (window.inventory[itemType] || 0) + quantity;
                } else {
                    window[itemType] = (window[itemType] || 0) + quantity;
                }
                
                updateAllDisplays(); // Changed alert to showNotification
                alert(`Granted ${quantity} ${itemType} to your inventory!`);
            }
        };
    }

    const clearServerDataBtn = document.getElementById("clear-server-data-btn");
    if (clearServerDataBtn) {
        clearServerDataBtn.onclick = () => {
            if (confirm("🚨 CRITICAL: This will permanently delete ALL player saves and world data from the server. This cannot be undone. Proceed?")) { // Changed alert to showNotification
                if (confirm("FINAL WARNING: Wipe all server storage now?")) {
                    socket.emit("clearServerData");
                }
            }
        };
    }

    const maintenanceBtn = document.getElementById("toggle-maintenance-btn");
    if (maintenanceBtn) {
        maintenanceBtn.onclick = () => {
            socket.emit("toggleMaintenanceMode", "7845");
        };
    }

    const grantPeashooterBtn = document.getElementById("grant-peashooter-btn");
    if (grantPeashooterBtn) {
        grantPeashooterBtn.onclick = () => {
            window.purchased_weapons.peashooter = true;
            showNotification("Peashooter granted! Press 'P' to equip it.", 'success', '🔫');
        };
    }

    const grantLaserBtn = document.getElementById("grant-laser-btn");
    if (grantLaserBtn) {
        grantLaserBtn.onclick = () => {
            window.purchased_weapons.laser = true;
            showNotification("Laser granted! Press 'L' to equip it.", 'success', '⚡');
        };
    }

    const grantVulcanBtn = document.getElementById("grant-vulcan-btn");
    if (grantVulcanBtn) {
        grantVulcanBtn.onclick = () => {
            window.purchased_weapons.vulcanMinigun = true;
            window.player_weapon = "vulcanMinigun";
            showNotification("Vulcan Minigun granted!", 'success', '💥');
        };
    }

    document.addEventListener('keyup', (e) => {
        if (e.code === 'Space' && window.player_weapon === 'laser') {
            window.isFiringLaser = false;
            playLaserSound(false); // Stop sound on key up
            shootLaser(); // Cleanup laser
        }
    });

    function updateWeather() {
        if (Date.now() > window.weatherState.nextChange) {
            const r = Math.random();
            if (r < 0.6) window.weatherState.type = 'clear';
            else if (r < 0.9) window.weatherState.type = 'rain';
            else window.weatherState.type = 'storm';
            window.weatherState.nextChange = Date.now() + 300000 + Math.random() * 300000; // Changed alert to showNotification
        }
    }

    function animate() { 
        // --- PERFORMANCE: Frame rate limiting for better performance ---
        const frameStartTime = performance.now();
        const targetFrameTime = 1000 / window.targetFPS;  // e.g., 16.67ms for 60fps
        const timeSinceLastFrame = frameStartTime - (window._lastFrameTime || 0);
        
        // Skip frame if we're rendering too fast (frame limiter)
        if (timeSinceLastFrame < targetFrameTime * 0.9) {
            window.currentGeminiGameLoop = requestAnimationFrame(animate);
            return;
        }
        window._lastFrameTime = frameStartTime;
        
        // Update aim angle and facing every frame in case player moved
        if (window.aimX !== undefined) {
            const originY = y_pos - 1.5 * radius;
            window.aimAngle = Math.atan2(window.aimY - originY, window.aimX - x_pos);
            if (window.aimX < x_pos) window.playerFacingDir = -1;
            else window.playerFacingDir = 1;
        }

        // --- DELTA TIME FOR FRAME-INDEPENDENT PHYSICS ---
        // Calculate delta time in seconds for smooth frame-rate-independent movement
        if (!window._deltaTimeLastFrame) window._deltaTimeLastFrame = frameStartTime;
        const deltaTime = Math.min((frameStartTime - window._deltaTimeLastFrame) / 1000, 0.033); // Cap at ~30ms to prevent huge jumps
        window._deltaTimeLastFrame = frameStartTime;
        window.deltaTime = deltaTime; // Make available globally for physics calculations
        
        // --- VISIBILITY FIX: Recalculate camera coordinates BEFORE chunk updates ---
        cameraX = Math.floor(x_pos - c.width / 2);
        cameraY = Math.floor(y_pos - c.height / 2);
        updateWorld();

        // Safety check for NaN values which cause "canvas breaking"
        if (isNaN(x_pos) || isNaN(y_pos)) {
            x_pos = targetX = window.respawnPoint.x;
            y_pos = targetY = window.respawnPoint.y;
        }

        // Calculate FPS
        const nowTime = performance.now();
        frameCount++;
        if (nowTime >= lastTime + 1000) {
            fps = frameCount;
            window.frameTimeData.fps = frameCount;
            frameCount = 0;
            lastTime = nowTime;
        }

        const prevGravity = window.wasGravityActive || false;
        updateWeather();
        checkSafety(); 
        const currentGravity = window.gravityActive;
        
        // Snap player to grid after being released from singularity pull/push if using grid move
        if (prevGravity && !currentGravity && settings.movementMode === 'grid') {
            targetX = Math.floor(targetX / block_size) * block_size + block_size / 2;
            targetY = Math.floor(targetY / block_size) * block_size + block_size / 2;
            x_pos = targetX;
            y_pos = targetY;
        }
        window.wasGravityActive = currentGravity;

        // Process continuous movement from pressed keys
        processMovement();
        
        // Update active effects
        const now = Date.now();
        if (window.speedBoost && now >= window.speedBoostEndTime) {
            window.speedBoost = false;
            alert("Speed Boost expired!");
        }
        if (window.orbMagnet && now >= window.orbMagnetEndTime) {
            window.orbMagnet = false;
            alert("Orb Magnet expired!");
        }
        
        // Update laser continuously when held
        if (window.isFiringLaser && window.player_weapon === 'laser') {
            shootLaser();
        }
        draw(); 
        
        // --- PERFORMANCE: Optimized Beeping Distance Search (Removed .map.sort) ---
        const maxDetectionRange = 500;
        let closestDist = Infinity;
        for (const p of window.anomalyPositions) {
            const dist = Math.hypot(p.gx * block_size + block_size/2 - x_pos, p.gy * block_size + block_size/2 - y_pos);
            if (dist < closestDist) closestDist = dist;
        }
            
        if (closestDist < maxDetectionRange) {
            const intensity = 1 - (closestDist / maxDetectionRange);
            playSingularityBeep(intensity);
        }

        // --- PERFORMANCE: Throttled Socket Emission (Movement Heartbeat) ---
        const emitInterval = 50; // ms
        const moveThreshold = 1.5; // pixels
        const moveVX = targetX - x_pos;
        const moveVY = targetY - y_pos;
        if (socket && socket.connected && gameActive && !isNaN(x_pos)) {
            const movedSignificantly = Math.hypot(x_pos - (window._lastEmitX || 0), y_pos - (window._lastEmitY || 0)) > moveThreshold;
            if (now - (window._lastEmitTime || 0) > emitInterval && movedSignificantly) {
                socket.emit("move", { 
                    x: x_pos, 
                    y: y_pos,
                    vx: moveVX,
                    vy: moveVY,
                    grounded: window.playerGrounded,
                    climbing: window.isClimbing,
                    health: window.playerHealth,
                    shield: window.playerShield,
                    name: window.playerUsername
                });
                window._lastEmitX = x_pos;
                window._lastEmitY = y_pos;
                window._lastEmitTime = now;
            }
        }

        // --- PERFORMANCE: Record frame time data ---
        const frameEndTime = performance.now();
        const frameTime = frameEndTime - frameStartTime;
        window.frameTimeData.lastFrameTime = frameTime;
        
        // Track slow frames (> 16.67ms = slower than 60fps)
        if (frameTime > 16.67) {
            window.frameTimeData.slowFrames++;
        }
        
        // Rolling average of frame times (last 60 frames)
        window.frameTimeBuffer.push(frameTime);
        if (window.frameTimeBuffer.length > 60) {
            window.frameTimeBuffer.shift();
        }
        if (window.frameTimeBuffer.length > 0) {
            const sum = window.frameTimeBuffer.reduce((a, b) => a + b, 0);
            window.frameTimeData.avgFrameTime = sum / window.frameTimeBuffer.length;
        }

        window.currentGeminiGameLoop = requestAnimationFrame(animate); 
    }

    function fixMenuAlignment() {
        const gameMenu = document.getElementById('game-menu-panel');
        if (gameMenu) {
            gameMenu.style.justifyItems = 'center';
            gameMenu.style.alignItems = 'center';
            gameMenu.style.textAlign = 'center';
        }
        const buttons = ['build-menu-btn', 'configs-menu-btn', 'game-shop-btn', 'arsenal-btn', 'game-chat-btn', 'stats-btn', 'world-menu-btn', 'inventory-menu-btn', 'craft-menu-btn', 'transfer-menu-btn'];
        buttons.forEach(id => {
            const btn = document.getElementById(id);
            if (btn) {
                btn.style.display = 'flex';
                btn.style.flexDirection = 'column';
                btn.style.alignItems = 'center';
                btn.style.justifyContent = 'center';
                btn.style.textAlign = 'center';
                btn.style.margin = 'auto';
                btn.style.width = 'fit-content';
                const label = btn.querySelector('.menu-label');
                if (label) {
                    label.style.fontSize = '9px';
                    label.style.width = '100%';
                    label.style.textAlign = 'center';
                }
                const icon = btn.querySelector('.menu-icon');
                if (icon) icon.style.textAlign = 'center';
            }
        });
    }
    
    generate();
    animate();
    console.log("Game init done");
})();