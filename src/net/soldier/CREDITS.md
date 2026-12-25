# Soldier model

- Clothing and gear: "Military_Character_Kit_Textured (CC0)" by britdawgmasterfunk, https://sketchfab.com/3d-models/military-character-kit-textured-cc0-7103a15d0c0141d6b3372e781e2f4e92. The author's text says "CC0, free to use in any capacity, no attribution needed". The Sketchfab licence field reads CC Attribution. On version 1.1 of the kit the author explains that the site does not let him untick it.
- Head and hands: MakeHuman base mesh through MPFB 2, CC0.

`a` is team A, `b` is team B. `*_far.bin` is the mesh for more than about 26 m. The format is described in `../soldier.js`.

# Movement

`../gait-data.js` is derived from CMU motion capture subjects 09, 16, 35 and 69, in Bruce Hahne's BVH conversion. The data used in this project was obtained from mocap.cs.cmu.edu. The database was created with funding from NSF EIA-0196217. It is free to use in commercial products. The motion data itself may not be resold, even converted.

# First-person hands

`src/weapons/hands-mesh.js` is the right hand of the MakeHuman base mesh through MPFB 2, CC0, straightened and cut at the forearm. The glove artwork on it is drawn in code.
