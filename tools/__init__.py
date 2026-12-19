from .registry import CATEGORIES, TOOLS, Tool, ToolError  # noqa: F401

# Importing a module registers its tools. Order here = order of tools within a category.
from . import pdf_tools  # noqa: F401,E402
from . import image_tools  # noqa: F401,E402
from . import video_tools  # noqa: F401,E402
from . import data_tools  # noqa: F401,E402
from . import util_tools  # noqa: F401,E402
from . import converters  # noqa: F401,E402
from . import color_tools  # noqa: F401,E402
from . import extra_tools  # noqa: F401,E402
from . import ai_tools  # noqa: F401,E402
from . import host_tools  # noqa: F401,E402
from . import net_tools  # noqa: F401,E402
from . import share_tools  # noqa: F401,E402
from . import media_tools  # noqa: F401,E402
from . import office_tools  # noqa: F401,E402
from . import server_extra  # noqa: F401,E402
from . import dev_extra  # noqa: F401,E402
from . import home_tools  # noqa: F401,E402
from . import media_extra  # noqa: F401,E402
from . import fun_tools  # noqa: F401,E402
from . import server_more  # noqa: F401,E402
from . import net_more  # noqa: F401,E402
from . import files_more  # noqa: F401,E402
from . import media_more  # noqa: F401,E402
from . import dev_more  # noqa: F401,E402
from . import docs_more  # noqa: F401,E402
from . import sec_more  # noqa: F401,E402
from . import photo_tools  # noqa: F401,E402
from . import ops_tools  # noqa: F401,E402
from . import collab_tools  # noqa: F401,E402
