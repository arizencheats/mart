import { initializeApp } from "https://www.gstatic.com/firebasejs/10.9.0/firebase-app.js";
import { 
  getAuth, 
  createUserWithEmailAndPassword, 
  signInWithEmailAndPassword, 
  onAuthStateChanged, 
  signOut,
  sendEmailVerification
} from "https://www.gstatic.com/firebasejs/10.9.0/firebase-auth.js";
import { 
  getFirestore, 
  collection, 
  getDocs, 
  doc, 
  setDoc, 
  getDoc,
  deleteDoc,
  addDoc
} from "https://www.gstatic.com/firebasejs/10.9.0/firebase-firestore.js";

// Your provided Firebase config
const firebaseConfig = {
  apiKey: "AIzaSyDEw_bzbtrdTOxW52QCPB6Ruf03pBNmies",
  authDomain: "arizen-d75f5.firebaseapp.com",
  projectId: "arizen-d75f5",
  storageBucket: "arizen-d75f5.firebasestorage.app",
  messagingSenderId: "403484041734",
  appId: "1:403484041734:web:f3059647817dbd15dc1987",
  measurementId: "G-T8414YML5H"
};

// Initialize Firebase
const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);

// Global State
let user = null;
let role = 'user'; // Defaults
let permissions = { manageProducts: true, manageOrders: false };
let products = [];
let orders = [];
let cart = [];

// DOM Elements
const loginOverlay = document.getElementById('login-overlay');
const globalLoader = document.getElementById('global-loader');
const mainHeader = document.getElementById('main-header');
const mainFooter = document.getElementById('main-footer');
const appContent = document.getElementById('app-content');
const dynamicNavActions = document.getElementById('dynamic-nav-actions');
const cartBtn = document.getElementById('cart-btn');
const searchContainer = document.getElementById('search-bar-container');
const currentRoleDisplay = document.getElementById('current-role-display');
const authError = document.getElementById('auth-error');
const authStatusMsg = document.getElementById('auth-status-msg');

// Cart DOM
const cartOverlay = document.getElementById('cart-overlay');
const cartDrawer = document.getElementById('cart-drawer');
const cartItemsContainer = document.getElementById('cart-items');
const cartCount = document.getElementById('cart-count');
const cartTotalPrice = document.getElementById('cart-total-price');

// --- AUTHENTICATION FLOW ---

// Listen to Auth changes
onAuthStateChanged(auth, async (activeUser) => {
  if (activeUser) {
    user = activeUser;
    
    // Check if email is verified
    if (!user.emailVerified) {
      authError.textContent = "Please verify your email before logging in. Check your inbox.";
      signOut(auth);
      globalLoader.style.display = 'none';
      return;
    }
    
    // Fetch User Role from Firestore (if exists)
    try {
      const userDocRef = doc(db, "users", user.uid);
      const userDoc = await getDoc(userDocRef);
      if (userDoc.exists()) {
        const data = userDoc.data();
        role = data.role || 'user';
        if (role === 'officer' && data.permissions) {
          permissions = data.permissions;
        }
      } else {
        // First time login logic: Auto create user doc
        // For testing purposes, if email is 'admin@luxemarket.com', auto-assign Admin (not standard practice, but good for demo)
        const isDemoAdmin = user.email.toLowerCase() === 'admin@luxemarket.com';
        const assignedRole = isDemoAdmin ? 'admin' : 'user';
        
        await setDoc(userDocRef, {
          email: user.email,
          role: assignedRole,
          createdAt: new Date().toISOString()
        });
        role = assignedRole;
      }
    } catch(e) {
      console.error("Error fetching user role: ", e);
      role = 'user'; // Fallback
    }

    // Load actual DB Data
    await fetchStoreData();
    
    // Setup UI
    loginOverlay.style.display = 'none';
    globalLoader.style.display = 'none';
    mainHeader.style.display = 'flex';
    mainFooter.style.display = 'block';
    
    let displayRoles = { 'user': 'Customer', 'officer': 'Officer', 'admin': 'Admin' };
    currentRoleDisplay.textContent = displayRoles[role] + " ▾";
    
    configureHeader();
    showPage(role === 'user' ? 'home' : 'dashboard');

  } else {
    // Logged Out State
    user = null;
    role = null;
    cart = [];
    updateCartUI();
    loginOverlay.style.display = 'flex';
    globalLoader.style.display = 'none';
    mainHeader.style.display = 'none';
    mainFooter.style.display = 'none';
    appContent.innerHTML = '';
    
    // Clean inputs
    document.getElementById('auth-email').value = '';
    document.getElementById('auth-password').value = '';
    authError.textContent = '';
    authStatusMsg.textContent = "Please login or sign up to continue.";
  }
});

// Exposed Auth Functions
window.handleLogin = async () => {
  const email = document.getElementById('auth-email').value;
  const pass = document.getElementById('auth-password').value;
  if (!email || !pass) return (authError.textContent = "Enter email and password.");
  
  authError.textContent = "";
  try {
    globalLoader.style.display = 'flex';
    await signInWithEmailAndPassword(auth, email, pass);
  } catch(error) {
    globalLoader.style.display = 'none';
    authError.textContent = error.message.replace('Firebase:', '').trim();
  }
};

window.handleSignUp = async () => {
  const email = document.getElementById('auth-email').value;
  const pass = document.getElementById('auth-password').value;
  if (!email || !pass) return (authError.textContent = "Enter email and password.");
  if (pass.length < 6) return (authError.textContent = "Password must be at least 6 characters.");
  
  authError.textContent = "";
  globalLoader.style.display = 'flex';
  try {
    const cred = await createUserWithEmailAndPassword(auth, email, pass);
    await sendEmailVerification(cred.user);
    // Explicitly sign out right after register so they must verify
    await signOut(auth);
    globalLoader.style.display = 'none';
    authError.style.color = 'var(--success-color)';
    authError.textContent = "Account created! Please check your email and verify your account, then login.";
  } catch(error) {
    globalLoader.style.display = 'none';
    authError.style.color = 'var(--danger-color)';
    authError.textContent = error.message.replace('Firebase:', '').trim();
  }
};

window.logout = async () => {
  if(confirm("Are you sure you want to logout?")) {
    await signOut(auth);
  }
};

// --- DATA FETCHING ---
async function fetchStoreData() {
  products = [];
  orders = [];
  
  try {
    // 1. Fetch Products
    const prodSnapshot = await getDocs(collection(db, "products"));
    prodSnapshot.forEach(docSnap => {
      products.push({ id: docSnap.id, ...docSnap.data() });
    });
    
    // Seed dummy data if store is totally empty
    if(products.length === 0 && role === 'admin') {
      await seedDummyProducts();
      return fetchStoreData(); // re-fetch after seeding
    }

    // 2. Fetch Orders (If privileged)
    if (role === 'admin' || role === 'officer') {
      const orderSnapshot = await getDocs(collection(db, "orders"));
      orderSnapshot.forEach(docSnap => {
        orders.push({ orderId: docSnap.id, ...docSnap.data() });
      });
      // Sort orders newest first roughly based on string ID (real app uses timestamp)
      orders.sort((a,b) => b.createdAt.localeCompare(a.createdAt));
    }
  } catch(err) {
    console.error("Data fetch error: ", err);
    alert("Could not load data from database. You may have missing Firestore Rules for production. Check console.");
  }
}

async function seedDummyProducts() {
  const dummyData = [
    { title: "SAMSUNG Galaxy F14 5G", price: 149.99, description: "128 GB ROM | 6 GB RAM. 50MP + 2MP. 6000 mAh Battery.", image: "https://images.unsplash.com/photo-1598327105666-5b89351cb31b?w=400&q=80" },
    { title: "APPLE iPhone 14", price: 799.00, description: "128 GB ROM. 15.49 cm (6.1 inch) Super Retina XDR Display. 12MP + 12MP.", image: "https://images.unsplash.com/photo-1511707171634-5f897ff02aa9?w=400&q=80" }
  ];
  const prodRef = collection(db, "products");
  for (let d of dummyData) {
    await addDoc(prodRef, d);
  }
}

// --- HEADER CONFIG ---
function configureHeader() {
  dynamicNavActions.innerHTML = '';
  
  if (role === 'user') {
    cartBtn.style.display = 'block';
    searchContainer.style.visibility = 'visible';
    dynamicNavActions.innerHTML = `<button class="dashboard-btn" onclick="window.showPage('home')">Home</button>`;
  } else {
    cartBtn.style.display = 'none'; // Admins/Officers don't shop
    searchContainer.style.visibility = 'hidden';
    dynamicNavActions.innerHTML = `
      <button class="dashboard-btn" onclick="window.showPage('home')">Store View</button>
      <button class="dashboard-btn" onclick="window.showPage('dashboard')">Dashboard</button>
    `;
  }
}

// --- CART LOGIC ---
const closeCartBtn = document.getElementById('close-cart');
cartBtn.addEventListener('click', toggleCart);
closeCartBtn.addEventListener('click', toggleCart);
cartOverlay.addEventListener('click', toggleCart);

function toggleCart() {
  cartOverlay.classList.toggle('active');
  cartDrawer.classList.toggle('active');
}

window.addToCart = (productId, event) => {
  if (event) event.stopPropagation();
  if (role !== 'user') return alert("Please login with a Customer account to shop.");
  
  const product = products.find(p => p.id === productId);
  if (product) {
    cart.push(product);
    updateCartUI();
    cartBtn.style.color = 'var(--warning-color)';
    setTimeout(() => cartBtn.style.color = 'white', 300);
  }
};

window.removeFromCart = (index) => {
  cart.splice(index, 1);
  updateCartUI();
};

function updateCartUI() {
  cartCount.textContent = cart.length;
  cartItemsContainer.innerHTML = '';
  let total = 0;
  
  if(cart.length === 0) {
    cartItemsContainer.innerHTML = '<div class="empty-state">Cart is Empty</div>';
  } else {
    cart.forEach((item, index) => {
      total += item.price;
      cartItemsContainer.innerHTML += `
        <div class="cart-item">
          <img src="${item.image}" class="cart-item-img">
          <div class="cart-item-info">
            <div>${item.title.substring(0,20)}...</div>
            <div class="cart-item-price">$${item.price.toFixed(2)}</div>
            <button onclick="window.removeFromCart(${index})" style="background:none; border:none; color:var(--text-muted); cursor:pointer; margin-top:5px; font-size:12px;">REMOVE</button>
          </div>
        </div>
      `;
    });
  }
  cartTotalPrice.textContent = total.toFixed(2);
}

// --- ROUTING ---
window.showPage = (page, data = null) => {
  window.scrollTo(0,0);
  appContent.innerHTML = '';
  
  if(cartOverlay.classList.contains('active')) toggleCart();
  
  switch(page) {
    case 'home': renderHome(); break;
    case 'product': renderProductDetail(data); break;
    case 'checkout': renderCheckout(); break;
    case 'dashboard': renderDashboard(data || 'orders'); break;
  }
};

// --- STOREFRONT VIEWS ---
function renderHome() {
  if(products.length === 0) {
    return appContent.innerHTML = `<div class="empty-state" style="margin-top:4rem;"><h2>No Products Available</h2><p>The Admin needs to add products to the catalog.</p></div>`;
  }

  let html = `<div class="product-grid">`;
  products.forEach(p => {
    html += `
      <div class="product-card" onclick="window.showPage('product', '${p.id}')">
        <div class="product-img-wrapper">
          <img src="${p.image}" class="product-img">
        </div>
        <div class="product-title">${p.title}</div>
        <div class="product-desc">${p.description}</div>
        <div class="product-price">$${p.price.toFixed(2)}</div>
    `;
    if (role === 'user') {
       html += `<button class="action-btn" onclick="window.addToCart('${p.id}', event)">Add to Cart</button>`;
    } else {
       html += `<div style="color:var(--text-muted); font-size:12px;">Store Preview</div>`;
    }
    html += `</div>`;
  });
  html += `</div>`;
  appContent.innerHTML = html;
}

function renderProductDetail(id) {
  const p = products.find(prod => prod.id === id);
  if(!p) return window.showPage('home');
  
  appContent.innerHTML = `
    <div style="margin-bottom: 1rem;"><a href="#" onclick="window.showPage('home')" style="color: var(--text-muted); text-decoration: none;">&larr; Back</a></div>
    <div class="product-detail">
      <div class="detail-img-container">
        <img src="${p.image}">
      </div>
      <div class="detail-info">
        <div class="detail-title">${p.title}</div>
        <div class="detail-price">$${p.price.toFixed(2)}</div>
        <div class="detail-desc"><b>Description:</b><br/>${p.description}</div>
        ${role === 'user' ? `<button class="action-btn" style="padding: 1rem 3rem;" onclick="window.addToCart('${p.id}')">🛒 ADD TO CART</button>` : ''}
      </div>
    </div>
  `;
}

function renderCheckout() {
  if (cart.length === 0 || role !== 'user') return window.showPage('home');
  
  const total = cart.reduce((sum, item) => sum + item.price, 0).toFixed(2);
  
  appContent.innerHTML = `
    <div class="form-card" style="background: white; box-shadow: var(--shadow-sm); border-radius: var(--radius-sm);">
      <h2 style="color: var(--primary-color); margin-bottom: 1.5rem;">Checkout</h2>
      <div class="notice">Total Amount to Pay: <b>$${total}</b></div>
      <div class="form-group">
        <label>Full Name</label>
        <input type="text" id="chk-name" placeholder="Enter your name">
      </div>
      <div class="form-group">
        <label>Delivery Address</label>
        <textarea id="chk-addr" rows="3" placeholder="Enter full address"></textarea>
      </div>
      <button class="action-btn secondary" style="width: 100%;" onclick="window.submitOrder()" id="btn-submit-order">Confirm Order</button>
    </div>
  `;
}

window.submitOrder = async () => {
  const name = document.getElementById('chk-name').value;
  const delivery = document.getElementById('chk-addr').value;
  if(!name || !delivery) return alert("Please fill name and address.");
  
  const total = cart.reduce((sum, item) => sum + item.price, 0);
  const btn = document.getElementById('btn-submit-order');
  btn.textContent = "Processing...";
  btn.disabled = true;

  try {
    // Generate order document in Firestore
    const newOrder = {
      customerId: user.uid,
      customerName: name,
      customerEmail: user.email,
      deliveryAddress: delivery,
      total: total,
      status: 'pending',
      itemsCount: cart.length,
      itemDetails: cart.map(i => ({ id: i.id, title: i.title, price: i.price })),
      createdAt: new Date().toISOString()
    };
    
    await addDoc(collection(db, "orders"), newOrder);
    
    // Clear cart locally
    cart = [];
    updateCartUI();
    
    appContent.innerHTML = `
      <div style="text-align: center; padding: 4rem; background: white; border-radius: var(--radius-sm);">
        <h1 style="color: var(--success-color); margin-bottom: 1rem;">Order Placed Successfully!</h1>
        <p style="color: var(--text-muted); margin-bottom: 2rem;">Thank you, ${name}. We have received your request.</p>
        <button class="action-btn" onclick="window.showPage('home')">Continue Shopping</button>
      </div>
    `;
  } catch(e) {
    alert("Error placing order: " + e.message);
    btn.textContent = "Confirm Order";
    btn.disabled = false;
  }
};

// --- DASHBOARD ---
function renderDashboard(activeTab = 'orders') {
  if (role === 'user') return window.showPage('home');
  
  const canManageProducts = role === 'admin' || (role === 'officer' && permissions.manageProducts);
  const canManageOrders = role === 'admin' || (role === 'officer' && permissions.manageOrders);
  
  let sidebarHtml = `
    <div class="dashboard-sidebar">
      <div style="padding: 0 1.5rem; margin-bottom: 1rem; color: var(--text-muted); font-size: 0.8rem; text-transform: uppercase;">
        Dashboard
      </div>
  `;
  
  if (canManageOrders) {
    sidebarHtml += `<div class="sidebar-item ${activeTab==='orders'?'active':''}" onclick="window.showPage('dashboard', 'orders')">Manage Orders</div>`;
  }
  if (canManageProducts) {
    sidebarHtml += `<div class="sidebar-item ${activeTab==='products'?'active':''}" onclick="window.showPage('dashboard', 'products')">Manage Products</div>`;
  }
  if (role === 'admin') {
    sidebarHtml += `<div class="sidebar-item ${activeTab==='settings'?'active':''}" onclick="window.showPage('dashboard', 'settings')">Officer Setup</div>`;
  }
  
  sidebarHtml += `</div>`;
  
  let contentHtml = `<div class="dashboard-content">`;
  
  if (activeTab === 'orders' && canManageOrders) {
    contentHtml += getOrdersHtml();
  } else if (activeTab === 'products' && canManageProducts) {
    contentHtml += getProductsHtml();
  } else if (activeTab === 'settings' && role === 'admin') {
    contentHtml += getSettingsHtml();
  } else {
    contentHtml += `<div class="empty-state">Select a valid menu item or you don't have permission to view this section.</div>`;
  }
  
  contentHtml += `</div>`;
  appContent.innerHTML = `<div class="dashboard-layout">${sidebarHtml}${contentHtml}</div>`;
}

// Orders View
function getOrdersHtml() {
  let html = `
    <h2>Customer Orders</h2>
    <p style="color:var(--text-muted); margin-bottom: 1rem;">View and process incoming user requests from Firestore.</p>
    <table class="data-table">
      <thead>
        <tr><th>ID</th><th>Customer</th><th>Amount</th><th>Items</th><th>Status</th><th>Action</th></tr>
      </thead>
      <tbody>
  `;
  
  if (orders.length === 0) {
    html += `<tr><td colspan="6" style="text-align:center; padding: 2rem;">No orders yet.</td></tr>`;
  } else {
    orders.forEach(o => {
      const bColor = o.status === 'pending' ? 'status-pending' : 'status-completed';
      const shortId = o.orderId.substring(0,6).toUpperCase();
      html += `
        <tr>
          <td style="font-family: monospace;">#${shortId}</td>
          <td>${o.customerName}<br><span style="font-size:11px; color:var(--text-muted);">${o.customerEmail}</span></td>
          <td>$${o.total.toFixed(2)}</td>
          <td>${o.itemsCount}</td>
          <td><span class="status-badge ${bColor}">${o.status.toUpperCase()}</span></td>
          <td>
            ${o.status === 'pending' 
              ? `<button class="action-btn secondary" id="btn-complete-${o.orderId}" style="padding: 0.3rem 0.5rem; font-size: 0.8rem;" onclick="window.completeOrder('${o.orderId}')">Mark Complete</button>`
              : '<span style="color:var(--success-color); font-size:0.85rem;">Done</span>'
            }
          </td>
        </tr>
      `;
    });
  }
  
  html += `</tbody></table>`;
  return html;
}

window.completeOrder = async (id) => {
  const btn = document.getElementById(`btn-complete-${id}`);
  btn.textContent = "Updating...";
  btn.disabled = true;
  
  try {
    const orderRef = doc(db, "orders", id);
    // Write strictly the exact fields (merge: true updates specific fields)
    await setDoc(orderRef, { status: 'completed' }, { merge: true });
    
    // Update local state arrays quickly rather than doing a full re-fetch just for a visual update
    const o = orders.find(x => x.orderId === id);
    if(o) o.status = 'completed';
    
    renderDashboard('orders');
  } catch(e) {
    alert("Could not update order: " + e.message);
    btn.textContent = "Mark Complete";
    btn.disabled = false;
  }
};

// Products View
function getProductsHtml() {
  let html = `
    <div style="display:flex; justify-content:space-between; align-items:center;">
      <h2>Product Catalog (Live DB)</h2>
      <button class="action-btn" onclick="window.showAddProductForm()" id="btn-add-prod">+ Auto-Add Concept Product</button>
    </div>
    <table class="data-table mt-1">
      <thead>
        <tr><th>DB ID</th><th>Image</th><th>Name</th><th>Price</th><th>Action</th></tr>
      </thead>
      <tbody>
  `;
  
  products.forEach(p => {
    const shortId = p.id.substring(0,8);
    html += `
      <tr>
        <td style="font-family: monospace;">${shortId}</td>
        <td><img src="${p.image}" style="width:40px; height:40px; object-fit:contain;"></td>
        <td>${p.title.substring(0,25)}...</td>
        <td>$${p.price.toFixed(2)}</td>
        <td><button class="action-btn danger" style="padding: 0.3rem 0.5rem; font-size: 0.8rem;" onclick="window.deleteProduct('${p.id}')">Delete</button></td>
      </tr>
    `;
  });
  
  html += `</tbody></table>`;
  return html;
}

window.deleteProduct = async (id) => {
  if(confirm("Are you sure you want to delete this product FROM FIREBASE?")) {
    try {
      globalLoader.style.display = 'flex';
      await deleteDoc(doc(db, "products", id));
      products = products.filter(p => p.id !== id);
      globalLoader.style.display = 'none';
      renderDashboard('products');
    } catch(e) {
      globalLoader.style.display = 'none';
      alert("Error deleting product: " + e.message);
    }
  }
}

window.showAddProductForm = async () => {
   const r = Math.floor(Math.random() * 9000) + 1000;
   const newProd = {
      title: "New Premium Gadget " + r,
      price: 15.99,
      description: "A newly added dummy product from the Admin dashboard straight into Firestore.",
      image: "https://images.unsplash.com/photo-1525547719571-a2d4ac8945e2?w=400&q=80"
  };
  
  try {
     const btn = document.getElementById('btn-add-prod');
     btn.textContent = "Adding...";
     btn.disabled = true;
     
     const docRef = await addDoc(collection(db, "products"), newProd);
     
     // Update cache
     products.unshift({ id: docRef.id, ...newProd });
     renderDashboard('products');
  } catch(e) {
    alert("Error adding product: " + e.message);
  }
}

// Settings View
function getSettingsHtml() {
  return `
    <h2>Officer Setup & Registration</h2>
    <div class="notice">
       <b>Note on adding Officers:</b> Currently, anyone who signs up using the main login screen is created as a "User". 
       <br><br>
       In a production application with Cloud Functions, you would invite officers here and the backend would elevate their roles. For this client-side demo without a backend node.js server, please manually create their account and change their 'role' field to 'officer' in the Firebase Firestore Database Console manually.
    </div>
    
  `;
}
