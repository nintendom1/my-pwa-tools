# Original fixture for the Ren'Py web spike. All text, images and audio are
# made for this repo (images/audio come from scripts/renpy/make-fixture-assets.mjs).
define config.save_directory = "hello-novel-fixture"
define config.name = "Hello Novel"

define n = Character("Narrator")
define m = Character("Mira", color="#ffb347")

image bg hills = "images/bg_hills.png"
image lantern = "images/lantern.png"

label start:
    scene bg hills
    play sound "audio/chime.wav"
    n "The path ends at a small hill, and a lantern waits there."
    show lantern at center
    m "You came. Do you want to carry the light, or leave it burning here?"

    menu:
        "Carry it":
            $ choice = "carry"
            m "Then we walk together."
        "Leave it":
            $ choice = "leave"
            m "Then we will find our way back to it."

    n "The wind settles. Your choice was: [choice]."
    n "This is the end of the fixture."
    return

# Minimal save/load screens. The game ships no GUI template, so these small
# screens are what provide default (slot based) save and load.
init python:
    config.overlay_screens.append("quick_menu")

screen quick_menu():
    hbox:
        xalign 1.0
        yalign 0.0
        spacing 12
        textbutton "Quick save" action QuickSave()
        textbutton "Save" action ShowMenu("save")
        textbutton "Load" action ShowMenu("load")

screen file_slots(title, load):
    frame:
        xfill True
        yfill True
        vbox:
            spacing 10
            text title
            for i in range(1, 4):
                if load:
                    textbutton "[title] [i]: [FileSaveName(i)]" action FileLoad(i, confirm=False)
                else:
                    textbutton "[title] [i]: [FileSaveName(i)]" action FileSave(i, confirm=False)
            textbutton "Return" action Return()

screen save():
    tag menu
    use file_slots("Save", False)

screen load():
    tag menu
    use file_slots("Load", True)
